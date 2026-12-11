package com.raffic.miboxremote

import android.hardware.input.InputManager
import android.os.Looper
import android.os.SystemClock
import android.view.InputDevice
import android.view.InputEvent
import android.view.KeyCharacterMap
import android.view.KeyEvent

/**
 * Runs ON THE TV BOX (not the phone) via `app_process`, started by MainActivity over ADB.
 * It stays alive and injects keys directly, skipping the ~300 ms JVM start of `input keyevent`.
 * Protocol on stdin, one per line: "<keycode>" or "t:<text>".
 */
object Injector {
    @JvmStatic
    fun main(args: Array<String>) {
        Looper.prepare()
        // Android 14+ moved injectInputEvent to InputManagerGlobal; older versions have InputManager.getInstance().
        val im: Any = try {
            Class.forName("android.hardware.input.InputManagerGlobal").getMethod("getInstance").invoke(null)!!
        } catch (e: ClassNotFoundException) {
            InputManager::class.java.getDeclaredMethod("getInstance").invoke(null)!!
        }
        val inject = im.javaClass.getMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType)
        val kcm = KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD)
        fun send(e: KeyEvent) { inject.invoke(im, e, 0) } // 0 = async, don't wait for the app to handle it

        println("ready")
        System.out.flush()

        System.`in`.bufferedReader().forEachLine { line ->
            runCatching {
                if (line.startsWith("t:")) {
                    kcm.getEvents(line.substring(2).toCharArray())?.forEach(::send)
                } else line.toIntOrNull()?.let { code ->
                    val now = SystemClock.uptimeMillis()
                    for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                        send(KeyEvent(now, now, action, code, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_KEYBOARD))
                    }
                }
            }.onFailure { System.err.println(it) }
        }
    }
}
