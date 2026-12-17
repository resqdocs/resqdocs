# Drittanbieter-Hinweise (Third-Party Notices)

<!-- Erzeugt von scripts/licenses/notices.mjs. Nicht von Hand ändern: node scripts/licenses/notices.mjs --write -->

ResQDocs (lizenziert unter `GPL-3.0-or-later`, siehe [`LICENSE`](LICENSE) und [`NOTICE.md`](NOTICE.md))
liefert die unten aufgeführten Komponenten Dritter mit aus. Jede Komponente unterliegt **ihrer eigenen
Lizenz**; die Copyright- und Lizenzhinweise bleiben erhalten.

Die App zeigt dieselbe Liste mit den vollständigen Lizenztexten offline unter **Einstellungen → Info &
Rechtliches → Drittanbieter-Lizenzen**. Quellen: `apps/pico-pwa/package-lock.json` und die installierten
Pakete (npm), `apps/pico-pwa/ios/App/Podfile.lock` (iOS), die Gradle-Dateien der App und der Plugins (Android)
sowie [`FIRMWARE_THIRD_PARTY_NOTICES.md`](FIRMWARE_THIRD_PARTY_NOTICES.md) (Bridge-Firmware). Die gepflegten
Listen und Lizenztexte liegen unter `apps/pico-pwa/licenses/`; `node scripts/licenses/check.mjs` prüft sie gegen
diese Quellen, der Build der App prüft das ausgelieferte Bundle.

## App: npm-Pakete im ausgelieferten Bundle

Ermittelt aus dem Bundle selbst (auch nachgeladene Teile). Tailwind CSS und daisyUI sind enthalten, weil ihr
erzeugtes CSS ausgeliefert wird.

| Paket | Version | Lizenz | Copyright |
|---|---|---|---|
| @capacitor-community/bluetooth-le | 8.4.0 | MIT | Copyright (c) 2021 Capacitor plugin for Bluetooth Low Energy |
| @capacitor-community/sqlite | 8.1.1 | MIT | Copyright (c) 2020-2024 Quéau Jean Pierre |
| @capacitor/app | 8.1.2 | MIT | Copyright 2020-present Ionic |
| @capacitor/core | 8.6.2 | MIT | Copyright (c) 2017-present Drifty Co. |
| @capacitor/filesystem | 8.1.5 | MIT | Copyright (c) 2025 Ionic |
| @capacitor/haptics | 8.0.2 | MIT | Copyright 2020-present Ionic |
| @capacitor/keyboard | 8.0.6 | MIT | Copyright 2020-present Ionic |
| @capacitor/preferences | 8.0.1 | MIT | Copyright 2020-present Ionic |
| @capacitor/share | 8.0.3 | MIT | Copyright 2020-present Ionic |
| @capacitor/synapse | 1.0.4 | ISC | Copyright (c) 2025 Ionic |
| @capgo/capacitor-social-login | 8.7.13 | MPL-2.0 | (ohne Copyright-Zeile im Lizenztext) |
| @vue/reactivity | 3.5.47 | MIT | Copyright (c) 2018-present, Yuxi (Evan) You |
| @vue/runtime-core | 3.5.47 | MIT | Copyright (c) 2018-present, Yuxi (Evan) You |
| @vue/runtime-dom | 3.5.47 | MIT | Copyright (c) 2018-present, Yuxi (Evan) You |
| @vue/shared | 3.5.47 | MIT | Copyright (c) 2018-present, Yuxi (Evan) You |
| @zxing/browser | 0.2.1 | MIT | Copyright (c) 2018 ZXing for JS |
| @zxing/library | 0.23.0 | Apache-2.0 | Copyright (c) 2005 Sun Microsystems, Inc.; Copyright © 2010-2014 University of Manchester; Copyright © 2010-2015 Stian Soiland-Reyes; Copyright © 2015 Peter Hull |
| capacitor-native-settings | 8.2.0 | MIT | Copyright (c) 2021 Raphael van der Woude |
| daisyui | 5.8.3 | MIT | Copyright (c) 2020 Pouya Saadeghi |
| tailwindcss | 4.3.5 | MIT | Copyright (c) Tailwind Labs, Inc. |
| ts-custom-error | 3.3.1 | MIT | Copyright (c) 2019 Adrien Gibrat https://github.com/adriengibrat |
| tslib | 2.8.1 | 0BSD | Copyright (c) Microsoft Corporation. |

## iOS: native Bibliotheken (Podfile.lock)

| Pod | Version | Lizenz | Copyright | Quelle |
|---|---|---|---|---|
| Capacitor | 8.6.2 | MIT | Copyright (c) 2017-present Drifty Co. | npm-Paket `@capacitor/ios` |
| CapacitorCordova | 8.6.2 | MIT | Copyright (c) 2017-present Drifty Co. | npm-Paket `@capacitor/ios` |
| CapacitorApp | 8.1.2 | MIT | Copyright 2020-present Ionic | npm-Paket `@capacitor/app` |
| CapacitorCommunityBluetoothLe | 8.4.0 | MIT | Copyright (c) 2021 Capacitor plugin for Bluetooth Low Energy | npm-Paket `@capacitor-community/bluetooth-le` |
| CapacitorCommunitySqlite | 8.1.1 | MIT | Copyright (c) 2020-2024 Quéau Jean Pierre | npm-Paket `@capacitor-community/sqlite` |
| CapacitorFilesystem | 8.1.5 | MIT | Copyright (c) 2025 Ionic | npm-Paket `@capacitor/filesystem` |
| CapacitorHaptics | 8.0.2 | MIT | Copyright 2020-present Ionic | npm-Paket `@capacitor/haptics` |
| CapacitorKeyboard | 8.0.6 | MIT | Copyright 2020-present Ionic | npm-Paket `@capacitor/keyboard` |
| CapacitorNativeSettings | 8.2.0 | MIT | Copyright (c) 2021 Raphael van der Woude | npm-Paket `capacitor-native-settings` |
| CapacitorPreferences | 8.0.1 | MIT | Copyright 2020-present Ionic | npm-Paket `@capacitor/preferences` |
| CapacitorShare | 8.0.3 | MIT | Copyright 2020-present Ionic | npm-Paket `@capacitor/share` |
| IONFilesystemLib | 2.0.1 | MIT | Copyright (c) 2025 Ionic | https://github.com/ionic-team/ion-ios-filesystem |
| SQLCipher | 4.10.0 | BSD-3-Clause | Copyright (c) 2025, ZETETIC LLC | https://github.com/sqlcipher/sqlcipher |
| ZIPFoundation | 0.9.21 | MIT | Copyright (c) 2017-2026 Thomas Zoechling (https://www.peakstep.com) | https://github.com/weichsel/ZIPFoundation |
| zxing-cpp | 3.1.1 | Apache-2.0 |  | https://github.com/zxing-cpp/zxing-cpp |

## Android: native Bibliotheken (Gradle)

Direkt eingebunden sind die Plugin-Projekte und Bibliotheken aus `android/app/build.gradle` und den
`build.gradle` der Plugins (Version wie von Gradle gewählt: die höchste angeforderte, Vorgaben aus
`constraints` eingerechnet). Die über sie mitkommenden (transitiven) Bibliotheken sind mit
`scripts/licenses/android-resolve.mjs` aus den Maven-Metadaten nachgerechnet (Spalte „über“); bei
„deklariert“ wählt Gradle über eine Abhängigkeit eine höhere Version als in den Gradle-Dateien steht.

`play-services-*` und `googleid` (für die Google-Anmeldung der Drive-Sicherung) sind Bibliotheken von Google
unter der [Android Software Development Kit License](https://developer.android.com/studio/terms), also keine
Open-Source-Lizenz.

| Bibliothek | Version | Lizenz | Copyright | über |
|---|---|---|---|---|
| Capacitor Android (`:capacitor-android`) | 8.6.2 | MIT | Copyright (c) 2017-present Drifty Co. | direkt |
| @capacitor-community/bluetooth-le (`:capacitor-community-bluetooth-le`) | 8.4.0 | MIT | Copyright (c) 2021 Capacitor plugin for Bluetooth Low Energy | direkt |
| @capacitor-community/sqlite (`:capacitor-community-sqlite`) | 8.1.1 | MIT | Copyright (c) 2020-2024 Quéau Jean Pierre | direkt |
| @capacitor/app (`:capacitor-app`) | 8.1.2 | MIT | Copyright 2020-present Ionic | direkt |
| @capacitor/filesystem (`:capacitor-filesystem`) | 8.1.5 | MIT | Copyright (c) 2025 Ionic | direkt |
| @capacitor/haptics (`:capacitor-haptics`) | 8.0.2 | MIT | Copyright 2020-present Ionic | direkt |
| @capacitor/keyboard (`:capacitor-keyboard`) | 8.0.6 | MIT | Copyright 2020-present Ionic | direkt |
| @capacitor/preferences (`:capacitor-preferences`) | 8.0.1 | MIT | Copyright 2020-present Ionic | direkt |
| @capacitor/share (`:capacitor-share`) | 8.0.3 | MIT | Copyright 2020-present Ionic | direkt |
| @capgo/capacitor-social-login (`:capgo-capacitor-social-login`) | 8.7.13 | MPL-2.0 |  | direkt |
| capacitor-native-settings (`:capacitor-native-settings`) | 8.2.0 | MIT | Copyright (c) 2021 Raphael van der Woude | direkt |
| androidx.activity:activity | 1.11.0 | Apache-2.0 |  | direkt |
| androidx.activity:activity-ktx | 1.11.0 | Apache-2.0 |  | io.ionic.libs:ionfilesystem-android |
| androidx.annotation:annotation | 1.9.1 | Apache-2.0 |  | androidx.activity:activity |
| androidx.annotation:annotation-experimental | 1.4.1 | Apache-2.0 |  | androidx.browser:browser |
| androidx.appcompat:appcompat | 1.7.1 | Apache-2.0 |  | direkt |
| androidx.appcompat:appcompat-resources | 1.7.1 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.arch.core:core-common | 2.2.0 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| androidx.arch.core:core-runtime | 2.2.0 | Apache-2.0 |  | androidx.room:room-runtime |
| androidx.biometric:biometric | 1.1.0 | Apache-2.0 |  | direkt |
| androidx.browser:browser | 1.10.0 | Apache-2.0 |  | direkt |
| androidx.camera:camera-camera2 | 1.7.0 | Apache-2.0 |  | direkt |
| androidx.camera:camera-camera2-pipe | 1.7.0 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| androidx.camera:camera-common | 1.7.0 | Apache-2.0 |  | androidx.camera:camera-core |
| androidx.camera:camera-core | 1.7.0 | Apache-2.0 AND BSD-3-Clause | Copyright 2011 The LibYuv Project Authors. All rights reserved. | direkt |
| androidx.camera:camera-lifecycle | 1.7.0 | Apache-2.0 |  | direkt |
| androidx.camera:camera-video | 1.7.0 | Apache-2.0 |  | androidx.camera:camera-view |
| androidx.camera:camera-view | 1.7.0 | Apache-2.0 |  | direkt |
| androidx.camera.featurecombinationquery:featurecombinationquery | 1.7.0 | Apache-2.0 |  | androidx.camera:camera-camera2-pipe |
| androidx.camera.viewfinder:viewfinder-core | 1.5.1 | Apache-2.0 |  | androidx.camera:camera-view |
| androidx.collection:collection | 1.4.2 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.concurrent:concurrent-futures | 1.3.0 | Apache-2.0 |  | direkt |
| androidx.concurrent:concurrent-futures-ktx | 1.3.0 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| androidx.coordinatorlayout:coordinatorlayout | 1.3.0 | Apache-2.0 |  | direkt |
| androidx.core:core | 1.17.0 | Apache-2.0 |  | direkt |
| androidx.core:core-backported-fixes | 1.0.0 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| androidx.core:core-ktx | 1.17.0 (deklariert 1.12.0) | Apache-2.0 |  | direkt |
| androidx.core:core-viewtree | 1.0.0 | Apache-2.0 |  | androidx.activity:activity |
| androidx.credentials:credentials | 1.5.0 | Apache-2.0 |  | direkt |
| androidx.credentials:credentials-play-services-auth | 1.5.0 | Apache-2.0 |  | direkt |
| androidx.cursoradapter:cursoradapter | 1.0.0 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.customview:customview | 1.0.0 | Apache-2.0 |  | androidx.coordinatorlayout:coordinatorlayout |
| androidx.drawerlayout:drawerlayout | 1.0.0 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.emoji2:emoji2 | 1.3.0 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.emoji2:emoji2-views-helper | 1.3.0 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.exifinterface:exifinterface | 1.4.2 | Apache-2.0 |  | androidx.camera:camera-core |
| androidx.fragment:fragment | 1.8.9 | Apache-2.0 |  | direkt |
| androidx.interpolator:interpolator | 1.0.0 | Apache-2.0 |  | androidx.browser:browser |
| androidx.lifecycle:lifecycle-common | 2.6.2 | Apache-2.0 |  | androidx.activity:activity |
| androidx.lifecycle:lifecycle-livedata | 2.6.2 | Apache-2.0 |  | androidx.camera:camera-core |
| androidx.lifecycle:lifecycle-livedata-core | 2.6.2 | Apache-2.0 |  | androidx.biometric:biometric |
| androidx.lifecycle:lifecycle-process | 2.6.2 | Apache-2.0 |  | androidx.emoji2:emoji2 |
| androidx.lifecycle:lifecycle-runtime | 2.6.2 | Apache-2.0 |  | androidx.activity:activity |
| androidx.lifecycle:lifecycle-runtime-ktx | 2.6.2 | Apache-2.0 |  | androidx.activity:activity-ktx |
| androidx.lifecycle:lifecycle-viewmodel | 2.6.2 | Apache-2.0 |  | androidx.activity:activity |
| androidx.lifecycle:lifecycle-viewmodel-ktx | 2.6.2 | Apache-2.0 |  | androidx.activity:activity-ktx |
| androidx.lifecycle:lifecycle-viewmodel-savedstate | 2.6.2 | Apache-2.0 |  | androidx.activity:activity |
| androidx.loader:loader | 1.1.0 | Apache-2.0 |  | androidx.fragment:fragment |
| androidx.media3:media3-common | 1.9.0 | Apache-2.0 |  | androidx.media3:media3-container |
| androidx.media3:media3-container | 1.9.0 | Apache-2.0 |  | androidx.camera:camera-video |
| androidx.media3:media3-muxer | 1.9.0 | Apache-2.0 |  | androidx.camera:camera-video |
| androidx.profileinstaller:profileinstaller | 1.4.0 | Apache-2.0 |  | androidx.activity:activity |
| androidx.resourceinspection:resourceinspection-annotation | 1.0.1 | Apache-2.0 |  | androidx.appcompat:appcompat |
| androidx.room:room-common | 2.6.1 | Apache-2.0 |  | androidx.room:room-runtime |
| androidx.room:room-runtime | 2.6.1 | Apache-2.0 |  | direkt |
| androidx.savedstate:savedstate | 1.2.1 | Apache-2.0 |  | androidx.activity:activity |
| androidx.savedstate:savedstate-ktx | 1.2.1 | Apache-2.0 |  | androidx.activity:activity-ktx |
| androidx.security:security-crypto | 1.1.0-alpha06 | Apache-2.0 |  | direkt |
| androidx.sqlite:sqlite | 2.6.2 (deklariert 2.4.0) | Apache-2.0 |  | direkt |
| androidx.sqlite:sqlite-framework | 2.6.2 | Apache-2.0 |  | androidx.room:room-runtime |
| androidx.startup:startup-runtime | 1.1.1 | Apache-2.0 |  | androidx.profileinstaller:profileinstaller |
| androidx.tracing:tracing | 1.3.0 | Apache-2.0 |  | androidx.activity:activity |
| androidx.tracing:tracing-ktx | 1.3.0 | Apache-2.0 |  | androidx.camera:camera-lifecycle |
| androidx.vectordrawable:vectordrawable | 1.1.0 | Apache-2.0 |  | androidx.appcompat:appcompat-resources |
| androidx.vectordrawable:vectordrawable-animated | 1.1.0 | Apache-2.0 |  | androidx.appcompat:appcompat-resources |
| androidx.versionedparcelable:versionedparcelable | 1.1.1 | Apache-2.0 |  | androidx.core:core |
| androidx.viewpager:viewpager | 1.0.0 | Apache-2.0 |  | androidx.fragment:fragment |
| androidx.webkit:webkit | 1.14.0 | Apache-2.0 |  | direkt |
| com.google.android.gms:play-services-auth | 21.4.0 | LicenseRef-Android-SDK |  | direkt |
| com.google.android.gms:play-services-auth-api-phone | 18.0.2 | LicenseRef-Android-SDK |  | com.google.android.gms:play-services-auth |
| com.google.android.gms:play-services-auth-base | 18.0.10 | LicenseRef-Android-SDK |  | com.google.android.gms:play-services-auth |
| com.google.android.gms:play-services-auth-blockstore | 16.4.0 | LicenseRef-Android-SDK |  | androidx.credentials:credentials-play-services-auth |
| com.google.android.gms:play-services-base | 18.5.0 | LicenseRef-Android-SDK |  | com.google.android.gms:play-services-auth |
| com.google.android.gms:play-services-basement | 18.5.0 | LicenseRef-Android-SDK |  | com.google.android.gms:play-services-auth |
| com.google.android.gms:play-services-fido | 21.0.0 | LicenseRef-Android-SDK |  | androidx.credentials:credentials-play-services-auth |
| com.google.android.gms:play-services-identity-credentials | 16.0.0-alpha02 | LicenseRef-Android-SDK |  | androidx.credentials:credentials-play-services-auth |
| com.google.android.gms:play-services-tasks | 18.2.0 | LicenseRef-Android-SDK |  | com.google.android.gms:play-services-auth |
| com.google.android.libraries.identity.googleid:googleid | 1.1.1 | LicenseRef-Android-SDK |  | direkt |
| com.google.androidbrowserhelper:androidbrowserhelper | 2.7.4 | Apache-2.0 |  | direkt |
| com.google.auto.value:auto-value-annotations | 1.6.3 | Apache-2.0 |  | androidx.camera:camera-core |
| com.google.code.gson:gson | 2.8.9 | Apache-2.0 |  | com.google.crypto.tink:tink-android |
| com.google.crypto.tink:tink-android | 1.8.0 | Apache-2.0 |  | androidx.security:security-crypto |
| com.google.dagger:dagger | 2.59 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| com.google.errorprone:error_prone_annotations | 2.36.0 | Apache-2.0 |  | com.google.guava:guava |
| com.google.guava:failureaccess | 1.0.3 | Apache-2.0 |  | com.google.guava:guava |
| com.google.guava:guava | 33.4.8-android | Apache-2.0 |  | com.google.androidbrowserhelper:androidbrowserhelper |
| com.google.j2objc:j2objc-annotations | 3.0.0 | Apache-2.0 |  | com.google.guava:guava |
| io.github.zxing-cpp:android | 3.1.1 | Apache-2.0 |  | direkt |
| io.ionic.libs:ionfilesystem-android | 1.1.1 | MIT | Copyright (c) 2025 Ionic | direkt |
| jakarta.inject:jakarta.inject-api | 2.0.1 | Apache-2.0 |  | com.google.dagger:dagger |
| javax.inject:javax.inject | 1 | Apache-2.0 |  | com.google.dagger:dagger |
| net.zetetic:sqlcipher-android | 4.17.0 | BSD-3-Clause | Copyright (c) 2008-2023, ZETETIC LLC | direkt |
| org.apache.cordova:framework | 14.0.1 | Apache-2.0 | Copyright 2015-2020 The Apache Software Foundation | direkt |
| org.jetbrains:annotations | 23.0.0 | Apache-2.0 |  | org.jetbrains.kotlin:kotlin-stdlib |
| org.jetbrains.kotlin:kotlin-stdlib | 2.4.21 | Apache-2.0 |  | direkt |
| org.jetbrains.kotlin:kotlin-stdlib-jdk7 | 1.9.0 | Apache-2.0 |  | com.google.android.gms:play-services-fido |
| org.jetbrains.kotlin:kotlin-stdlib-jdk8 | 1.8.22 | Apache-2.0 |  | com.google.android.libraries.identity.googleid:googleid |
| org.jetbrains.kotlinx:atomicfu | 0.28.0 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| org.jetbrains.kotlinx:kotlinx-coroutines-android | 1.9.0 | Apache-2.0 |  | androidx.camera:camera-camera2 |
| org.jetbrains.kotlinx:kotlinx-coroutines-core | 1.10.2 | Apache-2.0 |  | direkt |
| org.jspecify:jspecify | 1.0.0 | Apache-2.0 |  | androidx.browser:browser |

## Bridge-Firmware (`bridge_s2.bin`, mit der App ausgeliefert)

Einzelheiten, Pflichten und offene Punkte: [`FIRMWARE_THIRD_PARTY_NOTICES.md`](FIRMWARE_THIRD_PARTY_NOTICES.md).
Quellcode der Firmware: Ordner [`firmware/`](firmware/) dieses Repositorys.

| Komponente | Version | Lizenz | Copyright |
|---|---|---|---|
| arduino-pico Core | 6.5.0 | LGPL-2.1-or-later | Copyright (c) 2021 Earle F. Philhower, III |
| ArduinoCore-API | 1.5.1 | LGPL-2.1-or-later | Copyright (c) 2009-10 Hernando Barragan; Copyright 2011, Paul Stoffregen |
| Core-Bibliotheken WiFi, WebServer, lwIP_CYW43, lwIP_Ethernet, SPI, PicoOTA, LittleFS-Wrapper | (mit Core) | LGPL-2.1-or-later | Copyright (c) 2022 Earle F. Philhower, III; Copyright (c) 2015 Ivan Grokhotkov; Copyright (c) 2018 Arduino SA |
| Core-Bibliothek BLE | 0.9.0 | LGPL-2.1-or-later | Copyright (c) 2026 Earle F. Philhower, III |
| Keyboard | 1.0.3 | LGPL-2.1-or-later | Copyright (c) 2015, Arduino LLC; Copyright (c) 2011, Peter Barrett |
| HID_Keyboard | 1.0.4 | LGPL-2.1-or-later | Copyright (c) 2015, Arduino LLC; Copyright (c) 2011, Peter Barrett |
| EEPROM | 1.0 | LGPL-2.1-or-later | Copyright (c) 2021 Earle F. Philhower III; Copyright (c) 2014 Ivan Grokhotkov |
| pico-sdk | 2.3.1 | BSD-3-Clause | Copyright 2020 (c) 2020 Raspberry Pi (Trading) Ltd. |
| TinyUSB | 0.18.0 | MIT | Copyright (c) 2018, hathach (tinyusb.org) |
| cyw43-driver | 1.1.0 | LicenseRef-CYW43-RP | Copyright (C) 2019-2022 George Robotics Pty Ltd |
| BTstack | 1.6.2 | LicenseRef-BTstack-RP | Copyright (C) 2014 BlueKitchen GmbH |
| micro-ecc | e4d264b5 | BSD-2-Clause | Copyright (c) 2014, Kenneth MacKay |
| Rijndael | 20020903 | LicenseRef-PublicDomain |  |
| lwIP | 2.2.1 | BSD-3-Clause | Copyright (c) 2001, 2002 Swedish Institute of Computer Science. |
| BearSSL | aca1383 | MIT | Copyright (c) 2016 Thomas Pornin <pornin@bolet.org> |
| LittleFS | 2.11 | BSD-3-Clause | Copyright (c) 2022, The littlefs authors.; Copyright (c) 2017, Arm Limited. All rights reserved. |
| DHCP-Server (MicroPython) | (mit Core) | MIT | Copyright (c) 2018-2019 Damien P. George |
| ARM-optimiertes memcpy | (mit Core) | LicenseRef-ARM-memcpy | Copyright (c) 2011 ARM Ltd |
| newlib | 4.6.0 | LicenseRef-newlib | Copyright (c) 1994-2009 Red Hat, Inc. All rights reserved.; Copyright (c) 1981-2000 The Regents of the University of California.; Copyright (c) 1991 by AT&T.; Copyright (C) 1998-2001 by Lucent Technologies; Copyright 1989, 1990 Advanced Micro Devices, Inc.; Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.; Copyright (C) 2001 Hans-Peter Nilsson; Copyright (C) 1999, 2000, 2001, 2002 Stephane Carrez (stcarrez@nerim.fr); Copyright (c) 2001 Christopher G. Demetriou; Copyright 2002 SuperH, Inc. All rights reserved; Copyright (c) 1999 Kungliga Tekniska Högskolan; Copyright (c) 2000, 2001 Alexey Zelkin <phantom@FreeBSD.org>; Copyright (C) 1997 by Andrey A. Chernov, Moscow, Russia.; Copyright (c) 1997-2002 FreeBSD Project.; Copyright (c) 1984,2000 S.L. Moshier; Copyright (c)1999 Citrus Project,; Copyright (c) 1998 Todd C. Miller <Todd.Miller@courtesan.com>; Copyright (C) 1991 DJ Delorie; Copyright (C) 1990-1999, 2000, 2001 Free Software Foundation, Inc.; Copyright (C) 1996 Xavier Leroy (Xavier.Leroy@inria.fr); Copyright (c) 1993 Intel Corporation; Copyright 1992, 1993, 1994 Henry Spencer. All rights reserved.; Copyright (c) 2001 Mike Barcroft <mike@FreeBSD.org>; Copyright (c) 1999, 2000; Copyright (c) 2003, Artem B. Bityuckiy, SoftMine Corporation.; Copyright (c) 1995 Alex Tatmanjants <alex@elvisti.kiev.ua>; Copyright (c) 1998, M. Warner Losh <imp@freebsd.org>; Copyright (C) 1996 by Andrey A. Chernov, Moscow, Russia.; Copyright (c) 2001 Daniel Eischen <deischen@FreeBSD.org>.; Copyright (c) 2009-2022 Arm Ltd; Copyright (c) 2004, 2009 Xilinx, Inc. All rights reserved.; Copyright (c) 1996-2010,2014 Texas Instruments Incorporated; Copyright (c) 2004 National Semiconductor Corporation; Copyright (c) 2011, Adapteva, Inc.; Copyright (c) 2003 Altera Corporation; Copyright (c) 2008 Ed Schouten <ed@FreeBSD.org>; Copyright (c) 2015 Rolls-Royce Controls and Data Services Limited.; Copyright (C) 2014 FTDI (support@ftdichip.com); Copyright (c) 2015, Synopsys, Inc. All rights reserved.; Copyright (c) 2017 embedded brains GmbH; Copyright (c) 2015 John Baldwin <jhb@FreeBSD.org>.; Copyright (c) 2008, Jeffrey Roberson <jeff@freebsd.org>; Copyright (c) 2008 Nokia Corporation; Copyright (c) 2017 SiFive Inc. All rights reserved.; Copyright (c) 2014-2017 Mentor Graphics.; Copyright (c) 2018-2019 Dimitar Dimitrov <dimitar@dinux.eu>; Copyright (c) 2013 Andrew Turner <andrew@FreeBSD.ORG>; Copyright (c) 2004-2011 David Schultz <das@FreeBSD.ORG>; Copyright (c) 2020 C-SKY Microsystems All rights reserved.; Copyright (c) 1997 Peter Wemm <peter@freebsd.org>; Copyright (c) 1999-2023, Arm Limited.; Copyright (C) 2025 Mikael Hildenborg |
| GCC-Laufzeit (libgcc, libstdc++) | 16.1.0 | GPL-3.0-or-later WITH GCC-exception-3.1 | Copyright (C) 2009 Free Software Foundation, Inc. <http://fsf.org/>; Copyright (C) 2007 Free Software Foundation, Inc. <https://fsf.org/>; Copyright (C) <year> <name of author> |
| Crypto (arduinolibs) | 0.4.0 | MIT | Copyright (C) 2012, 2015 Southern Storm Software, Pty Ltd.; Copyright (c) 2020 Operator Foundation |
| uzlib (OTA-Bootloader) | (mit Core) | Zlib | Copyright (c) 2003 Joergen Ibsen; Copyright (c) 1997-2014 Simon Tatham; Copyright (c) 2014-2020 Paul Sokolovsky |

## npm-Pakete im Lockfile, die nicht ausgeliefert werden

Sie stehen im Produktionsbaum von `package-lock.json`, landen aber nicht im Bundle (der Build prüft das).

| Paket | Version | Grund |
|---|---|---|
| @babel/helper-string-parser | 7.29.17 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @babel/helper-validator-identifier | 7.29.17 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @babel/parser | 7.29.17 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @babel/types | 7.29.17 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @capacitor/android | 8.6.2 | nativer Teil von Capacitor: steht unter Android |
| @capacitor/ios | 8.6.2 | nativer Teil von Capacitor: steht unter iOS |
| @jridgewell/sourcemap-codec | 1.6.0 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @stencil/core | 4.43.5 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| @types/web-bluetooth | 0.0.20 | nur Typdefinitionen, kein Code |
| @vue/compiler-core | 3.5.47 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @vue/compiler-dom | 3.5.47 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @vue/compiler-sfc | 3.5.47 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @vue/compiler-ssr | 3.5.47 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| @vue/server-renderer | 3.5.47 | Server-Rendering von Vue: von der App nicht genutzt |
| @zxing/text-encoding | 0.9.0 | optionale Abhängigkeit von @zxing/library, wird nicht importiert |
| browser-fs-access | 0.35.0 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| core-util-is | 1.0.3 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| csstype | 3.2.4 | nur Typdefinitionen, kein Code |
| entities | 7.0.1 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| estree-walker | 2.0.2 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| immediate | 3.0.6 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| inherits | 2.0.4 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| isarray | 1.0.0 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| jeep-sqlite | 2.8.0 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| jszip | 3.10.1 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| lie | 3.3.0 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| lie | 3.1.1 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| localforage | 1.10.0 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| magic-string | 0.30.21 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| nanoid | 3.3.20 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| pako | 1.0.11 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| picocolors | 1.1.1 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| postcss | 8.5.34 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| process-nextick-args | 2.0.1 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| readable-stream | 2.3.8 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| safe-buffer | 5.1.2 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| setimmediate | 1.0.5 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| source-map-js | 1.3.0 | Vorlagen-Compiler von Vue: wird nur beim Build genutzt, nicht ausgeliefert |
| sql.js | 1.14.1 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| string_decoder | 1.1.1 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| util-deprecate | 1.0.2 | Web-Variante des SQLite-Plugins (jeep-sqlite): von der App nicht geladen, nicht im Bundle |
| vue | 3.5.47 | nur Weiterleitung: ausgeliefert werden @vue/runtime-dom, @vue/runtime-core, @vue/reactivity und @vue/shared |

Reine Build- und Entwicklungswerkzeuge (Vite, TypeScript, `vue-tsc`, `@vitejs/plugin-vue`, `@tailwindcss/vite`,
Capacitor-CLI u. a.) sind nicht Teil der App.
