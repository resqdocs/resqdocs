package app.resqdocs

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.MacAddress
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSpecifier
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.os.PatternMatcher
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Verbindet die App direkt mit dem WLAN der Bridge („ResQDocs-<ID>"), ohne Umweg ueber die
 * WLAN-Einstellungen.
 *
 * Weg: WifiNetworkSpecifier mit Praefix-Muster + ConnectivityManager.requestNetwork (ab Android 10).
 * Das System sucht selbst und zeigt die passenden Netze zur Auswahl; die App sieht keine WLAN-Liste.
 * Deshalb braucht es KEINE Standortberechtigung, nur die beiden Berechtigungen ohne Rueckfrage
 * CHANGE_NETWORK_STATE (Anfrage stellen) und ACCESS_WIFI_STATE (ist WLAN ueberhaupt an). Reines
 * Android-API, keine Google-Play-Dienste.
 *
 * Das so verbundene Netz gehoert nur dieser App und ist nie das Standardnetz des Handys. Damit die
 * Anfragen an die Bridge (CapacitorHttp) darueber laufen, wird der Prozess an das Netz gebunden
 * (bindProcessToNetwork). Folge: Solange die Bindung besteht, laeuft ALLER Netzverkehr der App ueber
 * das Bridge-WLAN, und das hat kein Internet. Geloest wird sie durch leave(), wenn das Netz
 * verschwindet (Bridge abgezogen, ausser Reichweite), und spaetestens mit dem Ende der App; Android
 * gibt die Anfrage dann selbst frei und das Handy kehrt in sein uebliches WLAN zurueck.
 *
 * Gezielte Anfrage (Maintainer 2026-12-07: die Netzauswahl des Systems blieb nach dem Verbinden offen): Kennt
 * die App Name UND Adresse (BSSID) einer Bridge, die der Nutzer schon einmal gewaehlt hat, fragt sie genau
 * dieses Netz an. Android verbindet dann ohne Auswahlfenster („Bypassing user approval“,
 * developer.android.com/develop/connectivity/wifi/wifi-bootstrap). Ist die Bridge nicht in Reichweite, endet
 * die Anfrage nach EXACT_TIMEOUT_MS mit "notFound"; die App fragt dann wie bisher per Praefix. Endet die gezielte
 * Anfrage deutlich VOR dem Zeitlimit (Nutzer hat eine Rueckfrage des Systems abgebrochen, System lehnt ab), ist das
 * "cancelled", nicht "notFound": sonst kaeme direkt danach noch ein zweites Auswahlfenster.
 * Die App fragt seit 2026-12-08 nur Netze gezielt an, die sie schon einmal verbunden hat (gezielt oder ueber die
 * Auswahl des Systems; sie merkt sich das je Name UND BSSID), und immer mit Zeitlimit (timeout: true). Fuer ein nie
 * gewaehltes Netz zeigt Android eine Rueckfrage, die ohne Bridge in Reichweite offen bliebe; dafuer nimmt die App
 * gleich die Auswahl per Praefix (bridgeWifiJoin.ts). Ohne Zeitlimit (aeltere Aufrufe) endet die Anfrage nur durch
 * Verbinden oder Abbruch des Nutzers ("cancelled"). Am Geraet zu pruefen (Testplan 31c, 36).
 *
 * join({ ssidPrefix, passphrase, ssid?, bssid?, timeout? }) -> { status: "connected" | "cancelled" | "notFound" | "wifiOff" | "unsupported" | "failed", detail? }
 * leave()                          -> {}
 * save({ ssid, passphrase })       -> { status: "saved" | "exists" | "cancelled" | "failed" | "unsupported" }
 *   „Im Handy speichern“ (ab Android 11): Android fragt mit eigenem Fenster, ob das WLAN gespeichert werden soll
 *   (Settings.ACTION_WIFI_ADD_NETWORKS). Danach ist es ein gewoehnliches gespeichertes WLAN: Android verbindet von
 *   selbst und zeigt das WLAN-Zeichen. Die Verbindung per join gehoert dagegen nur der App (kein Zeichen, nicht
 *   gemerkt). Anlass: Nach dem Umbenennen passte das gespeicherte WLAN eines Testers nicht mehr (3.0.0, Build 47).
 * status()                         -> { supported: boolean, held: boolean, sdkInt: number }
 * Ereignis "change" { held }       -> Bindung entstanden oder weggefallen
 *
 * Vor Android 10 gibt es den Weg nicht: "unsupported", die App zeigt dann „WLAN-Einstellungen oeffnen".
 */
@CapacitorPlugin(name = "ResQBridgeWifi")
class BridgeWifiPlugin : Plugin() {
    private var callback: ConnectivityManager.NetworkCallback? = null
    private var network: Network? = null
    private var pending: PluginCall? = null

    private val connectivity: ConnectivityManager
        get() = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    @PluginMethod
    fun join(call: PluginCall) {
        val prefix = call.getString("ssidPrefix").orEmpty()
        val passphrase = call.getString("passphrase").orEmpty()
        if (prefix.length < 3 || passphrase.length < 8) {
            call.reject("ssidPrefix und passphrase fehlen")
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.resolve(reply("unsupported"))
            return
        }
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        if (!wifi.isWifiEnabled) {
            // Bei ausgeschaltetem WLAN lehnt Android die Anfrage sofort ab; das saehe aus wie „abgebrochen".
            call.resolve(reply("wifiOff"))
            return
        }
        // Eine fruehere Anfrage zuerst freigeben: es gibt immer hoechstens eine.
        release()

        // Gezielt nur mit vollstaendigem Namen (mit dem Praefix) und gueltiger Adresse; sonst wie bisher per Praefix.
        val ssid = call.getString("ssid").orEmpty()
        val bssid = try {
            call.getString("bssid")?.let { MacAddress.fromString(it) }
        } catch (_: IllegalArgumentException) {
            null
        }
        val exact = ssid.startsWith(prefix) && ssid.length > prefix.length && bssid != null
        // Zeitlimit nur fuer ein Netz, das diese App schon einmal gezielt verbunden hat (keine offene Rueckfrage).
        val timed = exact && call.getBoolean("timeout", false) == true
        val builder = WifiNetworkSpecifier.Builder().setWpa2Passphrase(passphrase)
        if (exact) builder.setSsid(ssid).setBssid(bssid)
        else builder.setSsidPattern(PatternMatcher(prefix, PatternMatcher.PATTERN_PREFIX))
        val specifier = builder.build()
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) // die Bridge hat kein Internet
            .setNetworkSpecifier(specifier)
            .build()

        val startedAt = SystemClock.elapsedRealtime()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(available: Network) = onJoined(this, available)

            // Auswahl abgebrochen, kein passendes Netz gewaehlt oder Verbindung nicht zustande gekommen.
            // Android hat die Anfrage hier bereits selbst freigegeben.
            // Gezielt: Nur wenn das Zeitlimit (fast) abgelaufen ist, heisst das „diese Bridge ist nicht da“; frueher
            // ist es ein Abbruch (Rueckfrage des Systems abgelehnt) und loest kein zweites Auswahlfenster aus.
            override fun onUnavailable() = onGone(this, unavailableStatus(timed, SystemClock.elapsedRealtime() - startedAt))

            override fun onLost(lost: Network) = onGone(this, "failed")
        }
        synchronized(this) {
            callback = cb
            pending = call
        }
        try {
            if (timed) connectivity.requestNetwork(request, cb, EXACT_TIMEOUT_MS)
            else connectivity.requestNetwork(request, cb)
        } catch (e: RuntimeException) {
            synchronized(this) {
                callback = null
                pending = null
            }
            call.resolve(reply("failed", e.javaClass.simpleName))
        }
    }

    @PluginMethod
    fun leave(call: PluginCall) {
        release()
        call.resolve()
    }

    @PluginMethod
    fun save(call: PluginCall) {
        val ssid = call.getString("ssid").orEmpty()
        val passphrase = call.getString("passphrase").orEmpty()
        if (ssid.isEmpty() || ssid.length > 32 || passphrase.length < 8) {
            call.reject("ssid und passphrase fehlen")
            return
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            call.resolve(reply("unsupported"))
            return
        }
        val suggestion = WifiNetworkSuggestion.Builder().setSsid(ssid).setWpa2Passphrase(passphrase).build()
        val intent = Intent(Settings.ACTION_WIFI_ADD_NETWORKS)
            .putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, arrayListOf(suggestion))
        try {
            startActivityForResult(call, intent, "saveResult")
        } catch (e: RuntimeException) {
            // Kein Fenster dafuer (Hersteller hat es entfernt): nie abstuerzen, die App bietet die WLAN-Einstellungen an.
            call.resolve(reply("unsupported", e.javaClass.simpleName))
        }
    }

    /** Nullable wie im Scanner: Capacitor uebergibt null, wenn der Aufruf nicht mehr gespeichert ist. */
    @ActivityCallback
    private fun saveResult(pending: PluginCall?, result: ActivityResult) {
        val call = pending ?: return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(reply("cancelled"))
            return
        }
        val codes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            result.data?.getIntegerArrayListExtra(Settings.EXTRA_WIFI_NETWORK_RESULT_LIST)
        } else {
            null
        }
        call.resolve(reply(saveStatus(codes?.firstOrNull())))
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val result = JSObject()
        result.put("supported", Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
        result.put("held", synchronized(this) { network != null })
        result.put("sdkInt", Build.VERSION.SDK_INT) // Bluetooth zur Bridge erst ab 31 (ohne Standortrecht)
        call.resolve(result)
    }

    override fun handleOnDestroy() {
        release()
        super.handleOnDestroy()
    }

    private fun onJoined(cb: ConnectivityManager.NetworkCallback, available: Network) {
        val call: PluginCall?
        val bound: Boolean
        synchronized(this) {
            if (callback !== cb) return
            bound = connectivity.bindProcessToNetwork(available)
            network = if (bound) available else null
            call = pending
            pending = null
        }
        if (!bound) {
            release()
            call?.resolve(reply("failed", "bind"))
            return
        }
        call?.resolve(reply("connected"))
        notifyHeld(true)
    }

    /** Die Anfrage erledigt sich von Android aus: abgelehnt bzw. abgebrochen, oder das Netz ist weg. */
    private fun onGone(cb: ConnectivityManager.NetworkCallback, status: String) {
        val call: PluginCall?
        synchronized(this) {
            if (callback !== cb) return
            call = pending
            pending = null
        }
        release() // loest eine bestehende Bindung und meldet das als "change"
        call?.resolve(reply(status))
    }

    /** Bindung loesen und die Anfrage zurueckgeben. Mehrfach aufrufbar. */
    private fun release() {
        val cb: ConnectivityManager.NetworkCallback?
        val call: PluginCall?
        val wasHeld: Boolean
        synchronized(this) {
            cb = callback
            call = pending
            wasHeld = network != null
            callback = null
            pending = null
            network = null
        }
        if (wasHeld) connectivity.bindProcessToNetwork(null)
        if (cb != null) {
            try {
                connectivity.unregisterNetworkCallback(cb)
            } catch (_: IllegalArgumentException) {
                // schon von Android freigegeben (onUnavailable)
            }
        }
        call?.resolve(reply("cancelled"))
        if (wasHeld) notifyHeld(false)
    }

    private fun notifyHeld(held: Boolean) {
        val data = JSObject()
        data.put("held", held)
        notifyListeners("change", data)
    }

    private fun reply(status: String, detail: String? = null): JSObject {
        val result = JSObject()
        result.put("status", status)
        if (detail != null) result.put("detail", detail)
        return result
    }

    companion object {
        /** So lange sucht Android die bekannte Bridge, bevor die App wie bisher per Praefix fragt. */
        const val EXACT_TIMEOUT_MS = 8000

        /** Ab diesem Anteil des Zeitlimits gilt ein onUnavailable als abgelaufen (Zeitgeber sind nicht exakt). */
        const val EXACT_TIMEOUT_SHARE = 0.9

        /** onUnavailable zuordnen: ohne Zeitlimit = Abbruch; mit Zeitlimit notFound nur nach (fast) abgelaufenem Limit. */
        /** Ergebnis von ACTION_WIFI_ADD_NETWORKS zuordnen; ohne Liste (manche Hersteller) zaehlt RESULT_OK als gespeichert. */
        fun saveStatus(code: Int?): String = when (code) {
            null, Settings.ADD_WIFI_RESULT_SUCCESS -> "saved"
            Settings.ADD_WIFI_RESULT_ALREADY_EXISTS -> "exists"
            else -> "failed"
        }

        fun unavailableStatus(timed: Boolean, elapsedMs: Long): String =
            if (timed && elapsedMs >= (EXACT_TIMEOUT_MS * EXACT_TIMEOUT_SHARE).toLong()) "notFound" else "cancelled"
    }
}
