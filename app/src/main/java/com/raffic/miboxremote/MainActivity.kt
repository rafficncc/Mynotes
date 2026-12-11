package com.raffic.miboxremote

import android.app.Activity
import android.app.AlertDialog
import android.net.ConnectivityManager
import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import dadb.AdbKeyPair
import dadb.AdbShellPacket
import dadb.AdbShellStream
import dadb.Dadb
import java.io.File
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.Executors

private const val ADB_PORT = 5555
private const val REMOTE_APK = "/data/local/tmp/mibox-remote.apk"

class MainActivity : Activity() {

    private val io = Executors.newSingleThreadExecutor() // one queue keeps key presses in order
    @Volatile private var dadb: Dadb? = null
    @Volatile private var fast: AdbShellStream? = null // live pipe to Injector on the TV
    private lateinit var status: TextView
    private lateinit var ip: EditText
    private val prefs by lazy { getSharedPreferences("remote", MODE_PRIVATE) }

    private val keys = mapOf(
        R.id.ok to KeyEvent.KEYCODE_DPAD_CENTER,
        R.id.back to KeyEvent.KEYCODE_BACK,
        R.id.home to KeyEvent.KEYCODE_HOME,
        R.id.menu to KeyEvent.KEYCODE_MENU,
        R.id.settings to KeyEvent.KEYCODE_SETTINGS,
        R.id.power to KeyEvent.KEYCODE_POWER,
        R.id.mute to KeyEvent.KEYCODE_VOLUME_MUTE,
        R.id.playPause to KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
        R.id.rewind to KeyEvent.KEYCODE_MEDIA_REWIND,
        R.id.forward to KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
    )
    private val repeatingKeys = mapOf( // hold to repeat, for fast scrolling
        R.id.up to KeyEvent.KEYCODE_DPAD_UP,
        R.id.down to KeyEvent.KEYCODE_DPAD_DOWN,
        R.id.left to KeyEvent.KEYCODE_DPAD_LEFT,
        R.id.right to KeyEvent.KEYCODE_DPAD_RIGHT,
        R.id.volUp to KeyEvent.KEYCODE_VOLUME_UP,
        R.id.volDown to KeyEvent.KEYCODE_VOLUME_DOWN,
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        status = findViewById(R.id.status)
        ip = findViewById(R.id.ip)
        ip.setText(prefs.getString("ip", ""))

        findViewById<Button>(R.id.connect).setOnClickListener {
            val host = ip.text.toString().trim()
            io.execute { connect(host) }
        }
        findViewById<Button>(R.id.find).setOnClickListener { io.execute { discover() } }

        keys.forEach { (id, code) ->
            findViewById<View>(id).setOnClickListener { haptic(it); key(code) }
        }
        repeatingKeys.forEach { (id, code) -> repeatOnHold(findViewById(id), code) }

        val text = findViewById<EditText>(R.id.text)
        findViewById<Button>(R.id.sendText).setOnClickListener {
            val t = text.text.toString().replace("\n", " ")
            if (t.isNotEmpty()) exec("t:$t", inputTextCommand(t))
            text.setText("")
        }

        // Startup: last box first (fast), otherwise search the Wi-Fi.
        io.execute {
            val saved = prefs.getString("ip", null)
            if (saved.isNullOrEmpty() || !connect(saved)) discover()
        }
    }

    // Phone volume buttons control the TV while connected.
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (dadb != null && (keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN)) {
            key(keyCode)
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    // ---------- Discovery ----------

    /** Probes every address in the phone's /24 for an open ADB port, 128 at a time (~1 s). */
    private fun discover() {
        setStatus("Searching Wi‑Fi for your TV box…")
        val cm = getSystemService(ConnectivityManager::class.java)
        val me = cm.getLinkProperties(cm.activeNetwork)?.linkAddresses
            ?.map { it.address }?.filterIsInstance<Inet4Address>()?.firstOrNull()
            ?: return setStatus("Connect the phone to Wi‑Fi first")

        // shortcut: scans only the /24 around the phone; upgrade if your LAN is a larger subnet split across ranges
        val prefix = me.hostAddress!!.substringBeforeLast('.')
        val pool = Executors.newFixedThreadPool(128)
        val found = (1..254).map { "$prefix.$it" }.filter { it != me.hostAddress }
            .map { host -> pool.submit<String?> { if (portOpen(host)) host else null } }
            .mapNotNull { it.get() }
        pool.shutdown()

        when (found.size) {
            0 -> setStatus("No TV box found. Is USB debugging on and the box on the same Wi‑Fi?")
            1 -> connect(found[0])
            else -> runOnUiThread {
                AlertDialog.Builder(this)
                    .setTitle("Pick your TV box")
                    .setItems(found.toTypedArray()) { _, i -> io.execute { connect(found[i]) } }
                    .show()
            }
        }
    }

    private fun portOpen(host: String, timeoutMs: Int = 400) = try {
        Socket().use { it.connect(InetSocketAddress(host, ADB_PORT), timeoutMs) }
        true
    } catch (e: Exception) {
        false
    }

    // ---------- Connection (always called on io thread) ----------

    private fun connect(host: String): Boolean {
        if (host.isEmpty()) { setStatus("Enter the TV box IP or tap Find"); return false }
        if (!portOpen(host, 1500)) { setStatus("$host isn't answering on port $ADB_PORT"); return false }
        setStatus("Connecting to $host… accept the prompt on the TV")
        disconnect()
        return try {
            val d = Dadb.create(host, ADB_PORT, keyPair(), connectTimeout = 3000)
            // Blocks until the TV accepts our key (first time only).
            val model = d.shell("getprop ro.product.model").output.trim()
            dadb = d
            fast = runCatching { startInjector(d) }.getOrNull()
            prefs.edit().putString("ip", host).apply()
            runOnUiThread { ip.setText(host) }
            setStatus("Connected: $model ($host)" + if (fast == null) " · compatibility mode" else " · ⚡ fast mode")
            true
        } catch (e: Exception) {
            setStatus("Can't connect to $host: ${e.message ?: e.javaClass.simpleName}")
            false
        }
    }

    /** Copies this APK to the TV and runs Injector from it, so keys skip `input`'s slow startup. */
    private fun startInjector(d: Dadb): AdbShellStream {
        val apk = File(applicationInfo.sourceDir)
        // push() keeps our mtime, so size+mtime tells us if the TV already has this exact build
        val want = "${apk.length()} ${apk.lastModified() / 1000}"
        if (d.shell("stat -c '%s %Y' $REMOTE_APK").output.trim() != want) d.push(apk, REMOTE_APK)
        val s = d.openShell("CLASSPATH=$REMOTE_APK app_process / ${Injector::class.java.name}")
        while (true) {
            when (val p = s.read()) {
                is AdbShellPacket.StdOut -> if (String(p.payload).contains("ready")) return s
                is AdbShellPacket.Exit -> error("injector exited")
                else -> Unit // stderr; keep waiting
            }
        }
    }

    private fun disconnect() {
        runCatching { fast?.close() }
        runCatching { dadb?.close() }
        fast = null
        dadb = null
    }

    // ---------- Sending ----------

    private fun key(code: Int) = exec("$code", "input keyevent $code")

    /** Sends [fastLine] to the injector; falls back to a plain shell [fallback] command. */
    private fun exec(fastLine: String, fallback: String) {
        val d = dadb ?: return setStatus("Not connected — tap Find")
        io.execute {
            fast?.let { f ->
                try { f.write(fastLine + "\n"); return@execute } catch (e: Exception) { fast = null }
            }
            try {
                d.shell(fallback)
            } catch (e: Exception) {
                disconnect()
                setStatus("Disconnected — tap Find or Connect")
            }
        }
    }

    // Tap = one press; long-press = repeat every 80 ms until released.
    // shortcut: in compatibility mode each `input` takes ~300 ms, so held keys can queue up; fine in fast mode
    private fun repeatOnHold(v: View, code: Int) {
        val repeat = object : Runnable {
            override fun run() { key(code); v.postDelayed(this, 80) }
        }
        v.setOnClickListener { haptic(it); key(code) }
        v.setOnLongClickListener { haptic(it); v.post(repeat); true }
        v.setOnTouchListener { _, e ->
            if (e.action == MotionEvent.ACTION_UP || e.action == MotionEvent.ACTION_CANCEL) v.removeCallbacks(repeat)
            false
        }
    }

    private fun haptic(v: View) = v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)

    // Key is generated once; the TV remembers it after "Always allow from this computer".
    private fun keyPair(): AdbKeyPair {
        val priv = File(filesDir, "adbkey")
        val pub = File(filesDir, "adbkey.pub")
        if (!priv.exists() || !pub.exists()) AdbKeyPair.generate(priv, pub)
        return AdbKeyPair.read(priv, pub)
    }

    private fun setStatus(msg: String) = runOnUiThread { status.text = msg }

    override fun onDestroy() {
        super.onDestroy()
        io.execute { disconnect() }
        io.shutdown()
    }
}
