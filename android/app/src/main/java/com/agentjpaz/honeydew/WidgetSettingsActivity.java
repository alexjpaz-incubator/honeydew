package com.agentjpaz.honeydew;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.ContextThemeWrapper;
import android.view.View;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/**
 * The settings of one widget: what it shows, for which place, how large the text is, and its background.
 * The home screen opens it from the widget's menu (hold the widget, then its settings button).
 */
public final class WidgetSettingsActivity extends Activity {
    private int id;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        // Leaving without saving keeps the widget as it is.
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }
        Store store = new Store(this);
        WidgetOptions now = store.widget(id);
        Outstanding outstanding = store.outstanding();

        ContextThemeWrapper themed = new ContextThemeWrapper(this, android.R.style.Theme_DeviceDefault_Dialog_Alert);
        int pad = Math.round(20 * getResources().getDisplayMetrics().density);
        LinearLayout form = new LinearLayout(themed);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(pad, pad / 2, pad, 0);

        List<String> shows = List.of(WidgetOptions.ALL, WidgetOptions.TASKS, WidgetOptions.GET);
        RadioGroup show = group(themed, form, R.string.widget_show, shows.indexOf(now.show()),
                getString(R.string.widget_show_all), getString(R.string.widget_show_tasks), getString(R.string.widget_show_get));

        // The place chosen before stays on offer even when this Honeydew no longer has it.
        List<String> places = new ArrayList<>();
        places.add("");
        if (outstanding != null) places.addAll(outstanding.places);
        if (!places.contains(now.place())) places.add(now.place());
        String[] names = places.toArray(new String[0]);
        names[0] = getString(R.string.widget_place_all);
        RadioGroup place = places.size() > 1 ? group(themed, form, R.string.widget_place, places.indexOf(now.place()), names) : null;

        List<String> sizes = List.of(WidgetOptions.SMALL, WidgetOptions.NORMAL, WidgetOptions.LARGE);
        RadioGroup size = group(themed, form, R.string.widget_size, sizes.indexOf(now.size()),
                getString(R.string.widget_size_small), getString(R.string.widget_size_normal), getString(R.string.widget_size_large));

        CheckBox clear = new CheckBox(themed);
        clear.setText(R.string.widget_clear);
        clear.setChecked(now.clear());
        form.addView(clear);

        ScrollView scroll = new ScrollView(themed);
        scroll.addView(form);
        AlertDialog dialog = new AlertDialog.Builder(themed)
                .setTitle(R.string.widget_settings)
                .setView(scroll)
                .setNegativeButton(android.R.string.cancel, null)
                .setPositiveButton(R.string.widget_save, (d, which) -> save(new WidgetOptions(
                        shows.get(picked(show)),
                        place == null ? "" : places.get(picked(place)),
                        sizes.get(picked(size)),
                        clear.isChecked())))
                .create();
        dialog.setOnDismissListener(d -> finish());
        dialog.show();
    }

    /** A heading and one choice per label, with the one at {@code chosen} picked. */
    private static RadioGroup group(ContextThemeWrapper themed, LinearLayout form, int title, int chosen, String... labels) {
        TextView heading = new TextView(themed);
        heading.setText(title);
        heading.setTextAppearance(android.R.style.TextAppearance_DeviceDefault_Small);
        heading.setPadding(0, form.getPaddingLeft() / 2, 0, 0);
        form.addView(heading);
        RadioGroup group = new RadioGroup(themed);
        for (int i = 0; i < labels.length; i++) {
            RadioButton button = new RadioButton(themed);
            button.setId(View.generateViewId());
            button.setText(labels[i]);
            group.addView(button);
        }
        group.check(group.getChildAt(Math.max(chosen, 0)).getId());
        form.addView(group);
        return group;
    }

    private static int picked(RadioGroup group) {
        View on = group.findViewById(group.getCheckedRadioButtonId());
        return Math.max(group.indexOfChild(on), 0);
    }

    private void save(WidgetOptions options) {
        new Store(this).setWidget(id, options);
        HoneydewWidget.update(this, AppWidgetManager.getInstance(this), id);
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
    }
}
