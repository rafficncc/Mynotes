package com.raffic.miboxremote

import org.junit.Assert.assertEquals
import org.junit.Test

class CommandsTest {
    @Test fun spacesAndQuotesAreEscaped() {
        assertEquals("input text 'tom%sand%sjerry'", inputTextCommand("tom and jerry"))
        assertEquals("input text 'it'\\''s;%srm'", inputTextCommand("it's; rm"))
    }
}
