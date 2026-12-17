package app.resqdocs.scanner

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * Nativer Code-Scanner: eigene Vollbild-Activity mit CameraX + ZXing-C++.
 *
 * scan(options) -> { status: 'found', format, bytesBase64, text, diag }
 *                | { status: 'cancelled', diag } | { status: 'denied' } | { status: 'error', code }
 *
 * Mehrfach-Modus (Optionen multi, multiToggleLabel, doneLabel, countOne, countMany, duplicateLabel, known):
 * 'found' traegt zusaetzlich items: [{ format, bytesBase64, text }] mit allen Codes in Scan-Reihenfolge;
 * format/bytesBase64/text auf oberster Ebene sind die des ersten Codes. Mit multiToggleLabel (Schalter im
 * Kamerabild) tragen 'found' und 'cancelled' ausserdem multiOn = letzte Schalterstellung. Ohne diese
 * Optionen bleibt die Rueckgabe wie oben.
 *
 * Zoom: Option rememberedZoom (gemerkter Zoom der Scan-Art, 1 = Hauptlinse) setzt die ScanActivity sofort statt des
 * Start-Zooms. 'found' und 'cancelled' tragen zoom (Zoom beim Schliessen, fehlt ohne laufende Kamera) und
 * userZoomed (selbst gezoomt); die App merkt sich den Zoom nur bei userZoomed.
 *
 * Datenschutz (harte Grenze): Kamerabilder bleiben im Arbeitsspeicher der ScanActivity und werden nie
 * gespeichert, geloggt oder uebertragen. An die WebView geht nur der gelesene Inhalt. Weder dieses Plugin
 * noch die Activity enthalten Netzwerkcode; CameraX und ZXing-C++ ebenso nicht (geprueft).
 */
@CapacitorPlugin(
    name = "ResQScanner",
    permissions = [Permission(alias = "camera", strings = [Manifest.permission.CAMERA])],
)
class ScannerPlugin : Plugin() {

    /**
     * Callback-ID des Aufrufs, dessen ScanActivity zuletzt gestartet wurde und noch keine Antwort bekam.
     * scan() laeuft im Plugin-Thread von Capacitor, scanResult im Haupt-Thread.
     */
    @Volatile private var activeCallId: String? = null

    @PluginMethod
    fun scan(call: PluginCall) {
        supersedePending()
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback")
            return
        }
        startScan(call)
    }

    @PermissionCallback
    private fun cameraPermissionCallback(call: PluginCall) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            startScan(call)
        } else {
            call.resolve(JSObject().put("status", "denied"))
        }
    }

    /**
     * Ein neuer Scan loest einen noch offenen Vorgaenger ab: Dessen Aufruf bekommt sofort
     * { status: 'cancelled', diag: 'superseded' }, statt ewig zu haengen (die App verwirft die Antwort,
     * nativeScanner.ts liefert dafuer 'superseded'). Gemerkt ist er ueber Bridge.saveCall, das
     * startActivityForResult ausfuehrt; eine noch laufende alte ScanActivity schliesst die neue beim Start.
     */
    private fun supersedePending() {
        val previousId = activeCallId ?: return
        activeCallId = null
        val previous = bridge.getSavedCall(previousId) ?: return
        bridge.releaseCall(previous)
        previous.resolve(JSObject().put("status", "cancelled").put("diag", "superseded"))
    }

    private fun startScan(call: PluginCall) {
        val intent = Intent(context, ScanActivity::class.java)
        ScanOptions.fromCall(call).writeTo(intent)
        // Die ScanActivity gibt die ID mit dem Ergebnis zurueck, so ist die Antwort eines abgeloesten Scans erkennbar.
        intent.putExtra(ScanActivity.EXTRA_CALL_ID, call.callbackId)
        activeCallId = call.callbackId
        startActivityForResult(call, intent, "scanResult")
    }

    /**
     * Capacitor 8 sucht den Aufruf ueber Bridge.getSavedCall und uebergibt null, wenn er dort fehlt. Mit einem
     * nicht-null-Parameter endete das in einer NullPointerException, die Capacitor nur protokolliert; das Promise
     * blieb dann fuer immer offen. Deshalb nullable und ohne Aufruf nichts tun.
     */
    @ActivityCallback
    private fun scanResult(pending: PluginCall?, result: ActivityResult) {
        val call = pending ?: return
        val data = result.data
        // Antwort einer abgeloesten ScanActivity: Ihr Aufruf ist schon beantwortet, der aktuelle wartet weiter.
        val resultCallId = data?.getStringExtra(ScanActivity.EXTRA_CALL_ID)
        if (resultCallId != null && resultCallId != call.callbackId) return
        if (activeCallId == call.callbackId) activeCallId = null
        bridge.releaseCall(call)
        val diag = data?.getStringExtra(ScanActivity.EXTRA_DIAG) ?: ""
        when (result.resultCode) {
            Activity.RESULT_OK -> {
                val bytes = data?.getByteArrayExtra(ScanActivity.EXTRA_BYTES)
                if (bytes == null) {
                    call.resolve(JSObject().put("status", "error").put("code", "no_result"))
                    return
                }
                val out = JSObject()
                    .put("status", "found")
                    .put("format", data.getStringExtra(ScanActivity.EXTRA_FORMAT) ?: "")
                    .put("bytesBase64", Base64.encodeToString(bytes, Base64.NO_WRAP))
                    .put("text", data.getStringExtra(ScanActivity.EXTRA_TEXT) ?: "")
                    .put("diag", diag)
                // Nur mit Schalter bzw. im Mehrfach-Modus legt die ScanActivity die Liste und die Schalterstellung bei.
                val itemBytes = data.getStringArrayListExtra(ScanActivity.EXTRA_ITEM_BYTES)
                if (itemBytes != null) {
                    val itemTexts = data.getStringArrayListExtra(ScanActivity.EXTRA_ITEM_TEXTS)
                    val itemFormats = data.getStringArrayListExtra(ScanActivity.EXTRA_ITEM_FORMATS)
                    val items = JSArray()
                    for (i in itemBytes.indices) {
                        items.put(
                            JSObject()
                                .put("format", itemFormats?.getOrNull(i) ?: "")
                                .put("bytesBase64", itemBytes[i])
                                .put("text", itemTexts?.getOrNull(i) ?: ""),
                        )
                    }
                    out.put("items", items)
                }
                if (data.hasExtra(ScanActivity.EXTRA_MULTI_ON)) {
                    out.put("multiOn", data.getBooleanExtra(ScanActivity.EXTRA_MULTI_ON, false))
                }
                putZoom(out, data)
                call.resolve(out)
            }
            ScanActivity.RESULT_CAMERA_ERROR ->
                call.resolve(JSObject().put("status", "error").put("code", "camera").put("diag", diag))
            else -> {
                val out = JSObject().put("status", "cancelled").put("diag", diag)
                if (data != null && data.hasExtra(ScanActivity.EXTRA_MULTI_ON)) {
                    out.put("multiOn", data.getBooleanExtra(ScanActivity.EXTRA_MULTI_ON, false))
                }
                if (data != null) putZoom(out, data)
                call.resolve(out)
            }
        }
    }

    /** Zoom beim Schliessen und ob der Nutzer selbst gezoomt hat (nur dann merkt die App ihn sich). */
    private fun putZoom(out: JSObject, data: Intent) {
        if (data.hasExtra(ScanActivity.EXTRA_ZOOM)) {
            out.put("zoom", data.getFloatExtra(ScanActivity.EXTRA_ZOOM, 1f).toDouble())
        }
        out.put("userZoomed", data.getBooleanExtra(ScanActivity.EXTRA_USER_ZOOMED, false))
    }
}
