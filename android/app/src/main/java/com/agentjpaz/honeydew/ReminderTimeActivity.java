package com.agentjpaz.honeydew;

import android.app.Activity;
import android.app.TimePickerDialog;
import android.os.Bundle;
import android.text.format.DateFormat;
import android.widget.Toast;
import java.util.Calendar;

/** Chooses when the daily reminder comes. Opened from the app icon's menu or the reminder itself. */
public final class ReminderTimeActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        int minute = new Store(this).reminderMinute();
        TimePickerDialog dialog = new TimePickerDialog(this,
                android.R.style.Theme_DeviceDefault_Dialog_Alert,
                (picker, h, m) -> save(h, m),
                minute / 60, minute % 60, DateFormat.is24HourFormat(this));
        dialog.setOnDismissListener(d -> finish());
        dialog.show();
    }

    private void save(int hour, int minute) {
        new Store(this).setReminderMinute(hour * 60 + minute);
        RefreshWorker.schedule(this);
        Calendar time = Calendar.getInstance();
        time.set(Calendar.HOUR_OF_DAY, hour);
        time.set(Calendar.MINUTE, minute);
        String text = DateFormat.getTimeFormat(this).format(time.getTime());
        Toast.makeText(this, getString(R.string.reminder_saved, text), Toast.LENGTH_LONG).show();
    }
}
