package com.agentjpaz.honeydew;

import static org.junit.Assert.assertEquals;

import com.agentjpaz.updater.UpdateNow;
import org.junit.Test;

/** What "Update now" on the People screen answers. */
public class UpdateTest {
    @Test
    public void eachAnswerHasItsOwnWords() {
        assertEquals(R.string.update_newest, MainActivity.updateMessage(UpdateNow.NEWEST));
        assertEquals(R.string.update_installing, MainActivity.updateMessage(UpdateNow.INSTALLING));
        assertEquals(R.string.update_off, MainActivity.updateMessage(UpdateNow.OFF));
        assertEquals(R.string.update_failed, MainActivity.updateMessage(UpdateNow.FAILED));
    }
}
