package com.agentjpaz.honeydew;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertNull;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class PhotosTest {
    private static final Uri ONE = Uri.parse("content://photos/1");
    private static final Uri TWO = Uri.parse("content://photos/2");

    @Test
    public void severalChosenPhotosAllReachThePage() {
        ClipData clip = ClipData.newRawUri(null, ONE);
        clip.addItem(new ClipData.Item(TWO));
        Intent data = new Intent();
        data.setClipData(clip);
        assertArrayEquals(new Uri[] {ONE, TWO}, MainActivity.picked(Activity.RESULT_OK, data));
        assertNull(MainActivity.picked(Activity.RESULT_CANCELED, null));
    }
}
