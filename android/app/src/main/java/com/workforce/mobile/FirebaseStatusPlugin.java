package com.workforce.mobile;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Method;
import java.util.List;

/**
 * Safely checks whether FirebaseApp has been configured/initialized for this Android build
 * before @capacitor/push-notifications invokes FirebaseMessaging.getInstance() (which throws
 * an uncaught IllegalStateException on the native plugin thread if google-services.json is absent).
 */
@CapacitorPlugin(name = "FirebaseStatus")
public class FirebaseStatusPlugin extends Plugin {

    @PluginMethod
    public void isConfigured(PluginCall call) {
        JSObject result = new JSObject();
        boolean configured = false;
        try {
            Context context = getContext();
            int googleAppIdRes = context
                .getResources()
                .getIdentifier("google_app_id", "string", context.getPackageName());
            if (googleAppIdRes != 0) {
                Class<?> firebaseAppClass = Class.forName("com.google.firebase.FirebaseApp");
                Method getAppsMethod = firebaseAppClass.getMethod("getApps", Context.class);
                Object appsObj = getAppsMethod.invoke(null, context);
                if (appsObj instanceof List<?> apps && !apps.isEmpty()) {
                    configured = true;
                }
            }
        } catch (Throwable ignored) {
            configured = false;
        }
        result.put("configured", configured);
        call.resolve(result);
    }
}
