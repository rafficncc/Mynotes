package com.raffic.miboxremote

/** Builds a safe `input text` shell command: spaces become %s, the rest is single-quoted. */
fun inputTextCommand(text: String): String {
    val encoded = text.replace(" ", "%s").replace("'", "'\\''")
    return "input text '$encoded'"
}
