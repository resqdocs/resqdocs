package app.resqdocs;

import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;

import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Fehler melden: Absturz-Notiz so früh wie möglich (schreibt nur bei eingeschaltetem Fehlerprotokoll).
        // Abgesichert: Ein Fehler im Diagnose-Teil darf den App-Start nie verhindern (Build 44).
        try {
            app.resqdocs.DiagnosticsPlugin.installCrashHandler(this);
        } catch (Throwable ignored) {
        }
        // Nativer Code-Scanner (CameraX + ZXing-C++, GMS-frei) — VOR super.onCreate registrieren.
        registerPlugin(app.resqdocs.scanner.ScannerPlugin.class);
        // Bildschirm anlassen, solange die Bridge tippt und die App den Fortschritt zeigt.
        registerPlugin(app.resqdocs.KeepAwakePlugin.class);
        // Direkt ins WLAN der Bridge (ab Android 10, ohne Standortberechtigung).
        registerPlugin(app.resqdocs.BridgeWifiPlugin.class);
        // Farbe hinter den Systemleisten passend zum Thema der App.
        registerPlugin(app.resqdocs.AppChromePlugin.class);
        // Fehler melden: Geräteangaben und Absturz-Spuren für den Bericht, Neuaufbau nach Ende der WebView-Darstellung.
        registerPlugin(app.resqdocs.DiagnosticsPlugin.class);
        // Ein angetippter Link gehoert zu genau EINEM Start. Stellt Android die Activity spaeter wieder her
        // (Prozess beendet, Start aus „Letzte Apps"), haengt derselbe VIEW-Intent noch daran und wuerde
        // erneut zum Import angeboten. In diesen Faellen die Daten vom Intent nehmen, bevor Capacitor ihn liest.
        Intent intent = getIntent();
        boolean restored = savedInstanceState != null
                || (intent != null && (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0);
        if (restored && intent != null && intent.getData() != null) {
            intent.setData(null);
        }
        super.onCreate(savedInstanceState);
    }

    // @capgo/capacitor-social-login: der Google-Scope-Autorisierungsflow (drive.appdata) läuft über
    // startActivityForResult -> das Ergebnis MUSS hier ans Plugin durchgereicht werden, sonst schlägt
    // login() mit „You CANNOT use scopes without modifying the main activity" fehl.
    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN
                && requestCode < GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
            PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
            if (pluginHandle == null) {
                Log.i("Google Activity Result", "SocialLogin handle is null");
                return;
            }
            Plugin plugin = pluginHandle.getInstance();
            if (!(plugin instanceof SocialLoginPlugin)) {
                Log.i("Google Activity Result", "SocialLogin plugin instance is not SocialLoginPlugin");
                return;
            }
            ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
        }
    }

    // Marker-Methode des Interfaces: signalisiert dem Plugin, dass die Activity den Scope-Flow durchreicht.
    // Ohne implements ModifiedMainActivityForSocialLoginPlugin lehnt GoogleProvider login() mit Scopes sofort ab.
    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {}
}
