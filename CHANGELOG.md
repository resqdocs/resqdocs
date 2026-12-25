# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/).
## [3.0.2] - 2026-12-25

### Fixed

- Report a problem: reports sent from 3.0.0 and 3.0.1 cannot be opened by the recipient; reports sent from this version on can be read again. If you reported a problem recently, please send the report once more after the update

## [3.0.1] - 2026-12-17

### Changed

- Tapping the current tab twice in quick succession returns to its start: open subpages such as the PZN library in the settings or an opened protocol template close, and the tab scrolls to the top. A single tap only scrolls to the top and no longer closes anything, because the tab bar is easy to hit by accident
- Collapsible sections may contain collapsible sections: in the incident view each one collapses on its own; before, an inner collapsible section was shown flat and only collapsed with the outer one, and its "collapsible" switch was locked
- Incident view: more space between a field and a following section (and between a section and a following field); consecutive sections stay close together

### Fixed

- Templates tab: with the text templates group expanded, the page could be pushed sideways into empty space; long text templates with gaps caused this, and the list for inserting a text template in the incident view was affected as well

## [3.0.0] - 2026-12-17

### Added

- Bluetooth connection to the bridge as an alternative to Wi-Fi: the phone stays on its own network and keeps its internet connection (needs bridge firmware 0.6.0; on Android version 12 or later)
- Pairing phone and bridge with the bridge's button: once a phone is paired, the bridge only accepts jobs from paired phones, over Wi-Fi and Bluetooth; an own bridge stays paired for 365 days, a guest pairing for one shift lasts 14 hours
- My bridges: manage several own bridges and guest pairings, see the guests of an own bridge, hand a bridge over or remove it from this phone only; holding the bridge button for 10 seconds clears all pairings on the bridge
- Guided bridge setup after the update: connect over Wi-Fi, update the firmware to 0.6.0, pair, choose the connection method
- Bridge firmware 0.6.0 with Bluetooth and pairing, bundled with the app and installed over Wi-Fi; pairings and the stored button text are kept during the update
- PZN library: entries can be marked for anticoagulation (DOAC, vitamin K antagonist, heparin, antiplatelet drug) and diabetes (insulin, other antidiabetic drug)
- Medication plan add-on: an optional line for diabetes and anticoagulation in the protocol text and labels below the medication list, based on the PZN library
- Text templates with gaps (free text or choice), asked one after another when the template is inserted; inserted into a protocol template, a text template with gaps becomes a cloze section with required fields
- Single-choice fields can start without a preselected option
- Multi-choice fields can keep the order in which the options were tapped; options can be pinned to the front
- Cloze sections: "Own text" turns the cloze into an editable text field and back, keeping both
- PERRLA function for the pupil findings
- Conditions can check for a custom text and can be negated ("is not"); a dependent element can appear as "not collected" until it is tapped
- Sections can continue on the previous line ("Continuous"), like fields and functions
- Report a problem: an encrypted bug report sent only on request, with a full preview of its content; an optional local error log with a retention of 1 to 30 days
- Third-party licenses of the app and the bridge firmware in the settings, with links to the source code
- Android 11 and later: the bridge Wi-Fi can be saved in the phone so that the phone connects to the bridge by itself

### Changed

- Three tabs (Incident, Templates, Settings): text templates, protocol templates and protocol blocks are listed in the Templates tab, each group with a count and collapsible, with one shared "Receive" for all three
- New names: text snippets are now text templates, saved sections are protocol blocks and templates are protocol templates; stored content and shared links stay valid
- The scanner remembers the zoom set by the user, separately for package, medication plan and QR code
- Renaming the bridge closes the window and reconnects under the new name; removing a bridge from this phone always works, and a removed bridge is no longer shown
- Settings reorganised; the bridge page shows connection method, my bridges, this bridge and target device settings
- One connect window for Wi-Fi and Bluetooth that offers to send right after connecting
- PZN library redesigned as a regular settings page with search, filters and step-by-step completion of missing strengths
- Incident view: every section is a card with a grey header band; "Delete incident" is also available at the top
- Sharing: the dialog starts with the selected protocol template; more items are added with "Share more"
- Backup and cloud sync only read the libraries when something has changed, which saves battery and memory with a large PZN library
- Wi-Fi bridge checks only run in the incident and settings views, with a growing interval while the bridge is away
- Small phones: nothing extends beyond the screen; the status buttons next to the fields are easier to hit
- Android: if the app's view is terminated (for example on low memory), the app restarts and the running incident is restored
- Dependency updates (Vite 8.4.2, Vue 3.5.47, @vitejs/plugin-vue 6.1.1, vue-tsc 3.4.1, Capacitor CLI 8.7.1); new for Bluetooth: @capacitor-community/bluetooth-le 8.4.0

### Fixed

- Backup with a large PZN library could run out of memory on Android and close the app; the library is now read in parts
- Android with an older system WebView: vibration failed on every tap
- Error log: events during app start are no longer lost
- Protocol templates from 2.x: "Starts without selection" on a single-choice field had no effect before 3.0.0; it is removed once during the upgrade so that saved templates keep starting as before
- Connecting over Wi-Fi: if the known bridge cannot be reached, the button now searches for any bridge nearby
- Sharing: the dialog no longer shows the link of the previously shared protocol template
- Scanning: a second scan shortly after the first opens the camera reliably again
- Cloze sections: the "Continuous" switch had no effect on elements directly below the sentence

## [2.5.0] - 2026-12-03

### Added

- Swipe gestures on iPhone: swiping from the left edge goes back from an opened template and from the settings subpages; bottom sheets and full-screen windows can be dragged down to close (windows at their title bar)
- Empty lists: the medication list and the contacts show their add and scan buttons directly below the row as long as nothing has been entered
- Setting for the search field in long option lists: at the bottom above the keyboard or at the top

### Changed

- Long option lists (16 options or more) open full screen; chosen options are shown at the top, and after ticking an option the search term stays selected, so further hits can be ticked or a new number typed over it
- Medication list and contacts: the add and scan buttons stay fixed at the bottom of the window, also with long lists and above the keyboard
- Smoother animations: full frame rate on 120 Hz iPhones; sections open and close instantly and their content fades in
- Dependency updates (Vite 8.4, daisyUI 5.8.3, CameraX 1.7.0, ZIPFoundation 0.9.21)

### Fixed

- Required multi-select: unticking the only default option showed an empty checkbox although the option stayed selected

## [2.4.0] - 2026-11-29

### Added

- Select field with "custom": a new option lets the custom input start with an empty field instead of the current selection as text
- Text field with a default value: a new option lets the own value start with an empty field instead of the default value; in a cloze text the default is shown as the selected entry below the empty field
- In both cases, text the user has already written is kept

### Fixed

- Editing options: spaces at the start, at the end and several in a row are kept when applying, so spaces can be used to lay out the protocol text; a tab in pasted text becomes a space

## [2.3.1] - 2026-11-25

### Fixed

- Filling in a cloze text: a function in a gap (for example ZOPS, the medication list or contacts) opens its window above the fill-in view again; before, tapping it did nothing
- Setting up a cloze text with many gaps: the list of gaps scrolls, the text and the settings of the gap stay usable, and the selected gap moves into view
- Filling in a cloze text: the current gap keeps a distance from the edge and is no longer cut off
- With a connected keyboard, Escape closes only the topmost window in the cloze text, the medication list and the contacts

## [2.3.0] - 2026-11-25

### Added

- Scan several packages in a row: a "Multiple packages" switch in the camera view keeps the camera open, counts the packages and adds them all with "Done"; a medication that is already in the list shows "Already in the list" and is not added again
- Maintain the own PZN library while scanning: an icon next to a medication adds its PZN with the entered name, in the review window after a plan scan and in the list; it appears once a name replaces the "PZN" placeholder, and changes to name or strength of a known entry can be saved
- Target device "This device": when documenting on the phone that runs the app, the case view offers "Copy protocol text" instead of the bridge
- Import notice: a template that uses functions of a newer app version names them when it is imported; exported files record which functions a template uses

### Changed

- Medication list and contacts: the case view shows one line with the entries, like the scores; a tap opens the list in a full-screen window with "Done" at the top, and adding the next medication takes one tap
- After a medication plan scan, applying the medications returns directly to the case view; the review window fills the screen
- The header shows only the logo and one button for the introduction and the manual
- Templates on phones: the list comes first, a tap opens the template as its own page with a back button
- Template structure: each row has a "more" button with move, duplicate and delete; deleted rows come back with "Undo", including their values in the running case
- Case view: the explanation of the fill states sits behind an info button, "not collected" is shown on the right, a section set to "not collected" keeps its frame
- Building blocks: the import button opens the file picker directly
- Plain wording instead of technical terms in the settings and when sharing
- The external scanner mode of the medication plan is removed; pasting the code as text remains
- Enabling "Show title in protocol text" on a new field produces "Pulse: 80"

### Fixed

- Tapping outside an input window such as NEWS2 discarded all entered values; it now closes only while nothing was changed
- After adding a medication, a contact or a text snippet, the cursor is placed in the new field again
- The areas behind the system bars follow what the page shows
- Tapping a section highlights it within its rounded corners

## [2.2.0] - 2026-11-24

### Added

- Connect to the bridge from the app: without a connected bridge, the case view shows "Connect to ResQDocs bridge" instead of a disabled send button; "Join bridge Wi-Fi" joins the bridge network directly (iOS via hotspot configuration, Android 10+ via a network request, no location access); "Connect manually" shows the network name and passphrase, tapping the passphrase copies it
- Settings, Bridge: join and leave the bridge Wi-Fi; while the app is connected to it, the app itself has no internet access
- Haptic feedback for key actions such as sending to the bridge, adjustable in settings from off to many places
- Notice listing characters the bridge cannot type, below "Send to target device"

### Changed

- Fixed app shell: header and tab bar stay in place, each tab scrolls on its own and keeps its position, tabs fade in on switch
- Keyboard handling via @capacitor/keyboard: the view adapts once to the keyboard, the large text window stays still while typing, the iOS accessory bar above the keyboard is hidden
- Protocol text: typographic quotes, dashes and ellipses from the phone keyboard are output as ", - and ...; emoji and pictographic symbols are not accepted while filling in a case and are left out of the protocol text
- Function rows on one line are separated by "; " instead of the middle dot, which the bridge cannot type; templates that stored the middle dot explicitly get the semicolon as well
- First start: one notice instead of two, shown again only when its text changes
- "Finish" is now "Delete case"; terms are unified across the app
- Import from file opens the file picker directly, only one sheet is open at a time, the confirmation matches the current tab
- Launch screen with the app logo in light and dark; the app starts in the chosen appearance
- The "Classic" design is removed; ResQDocs is the only design, in light, dark or system appearance
- Settings: on/off options are switches
- Android back closes the topmost window, then the sub-page, then returns to the case tab
- The spinner in the header only turns while a check was requested or the bridge is typing
- Large text fields keep a fixed two-line preview height

### Fixed

- A field without a title shows "Untitled field" instead of an internal id
- The NEWS2 result contained a dash the bridge could not type
- Settings, Bridge opens at the top, nothing shifts while loading, the target device selection is fully readable
- Android: the areas behind the system bars use the app background instead of grey bars

## [2.1.3] - 2026-11-23

### Changed

- Online editor: a notice appears when a new version is available; "Update now" saves first and then reloads the page

### Fixed

- Set up cloze text: answers typed for a choice gap stay with that gap when another gap is tapped right afterwards; before, they ended up on the second gap and were missing from the first
- Set up cloze text: "Insert gap here" right after typing answers no longer removes the answers

## [2.1.2] - 2026-11-23

### Added

- Template structure: sections can be collapsed and expanded; the arrow in front of a section toggles it, and "Collapse" and "Expand" above the structure apply to all sections; a collapsed section shows how many elements it contains; tapping the name still opens the properties

### Changed

- Set up cloze text: there is a single view; tapping the text only places the cursor; a gap is created only with "Gap from selection", "Insert gap here" or by typing {Name}; gaps are highlighted in the text and listed below it for configuration
- Template structure: guide lines show what belongs to which section, and section names are bold
- Online editor: an open card is closed with "Done" instead of an X; "Save for other templates" carries the symbol of the saved sections and closes the card afterwards; saved sections and text snippets are deleted with a trash icon

## [2.1.1] - 2026-11-22

### Changed

- Short links: when sharing, the field shows only the code (e.g. VLm6X) in a large font, and "Copy" still copies the full link; to receive, the code alone is enough, resq.li/... with or without https:// and the long link work as well; codes are case-sensitive
- The ? in the top right opens the introduction and the guide; a "Guide" button in the top left of every introduction page leads to the guide on resqdocs.app
- Online editor: cloze text is named and shown as in the app, with its own symbol
- Transfer links show a preview image and description in messengers, and the receive page follows the look of the website

### Fixed

- Cloze text: gaps revealed by an answer come up next during "Fill in" and are included in the counter; before, the walk-through ended early
- Content no longer shows through below the button bar of a window while scrolling (e.g. below "Close" in the "Data" window)
- A typed short link or code clearly reports when it is incomplete or spelled incorrectly

## [2.1.0] - 2026-11-21

### Added

- Sharing and export can include saved sections and text snippets; on import you choose what to take over and pick a new name when one is already taken
- Short links: when sharing a link, an optional short link (resq.li/...) is easier to type and read out; with a short link the transfer service can read the content until it expires or is taken over, the QR code keeps the long link, and unticking the option deletes the short link
- The options of a choice field are edited in a dedicated window: a full-screen list on phones, a table on tablets and in the online editor; renaming an option keeps defaults and rules that refer to it, and removing an option used by a rule asks first
- Multiple choice: the selected values can be joined as a list ("a, b and c"), with commas, with semicolons or with a custom separator

### Changed

- "Read once" links count as opened only when the content is taken over; cancelling an import keeps the link usable
- A tapped link opens the app and asks only once whether to take over the content
- Cloze text: "Fill in" asks for every gap in turn, including choice gaps with a preset answer
- The case preview shows the protocol text like the template preview, without line wrapping
- Online editor: "Export" and "All" open the share dialog, where sections and text snippets can be added

### Fixed

- Long names no longer overflow when sharing on iPhone
- The answers of a choice gap no longer reset when the keyboard closes
- Deleting an option in the options table asks first
- Bottom sheets keep their distance from the system navigation bar, so "Close" stays reachable
- A new text snippet is scrolled into view after it is created
- An import reports only what was actually saved

## [2.0.0] - 2026-11-18

### Added

- Cloze text: a section can output its content as free text in which fields appear as gaps; during a case the gaps are filled one after another in a dedicated window or tapped directly
- A gap can be free text, a choice, a multiple choice (with search for long lists), a function such as the medication plan or NEWS2, or the value of a field elsewhere in the template
- Cloze texts can be set up in the app and in the online editor: tapping or selecting a word turns it into a gap; a whole protocol can be a single cloze text

### Changed

- The case preview wraps long lines so the text can be proofread on a phone without horizontal scrolling
- Better readability, also in sunlight: secondary text and the borders of inputs, checkboxes and switches have more contrast
- Switches, answer rows and the bottom bar show visible feedback while pressed
- NEWS2 names an impossible SpO2 value directly in the status line
- Text snippets are edited in the large writing window, like the large text field in a case

### Fixed

- Dialogs with the on-screen keyboard open: the title stays visible, the action buttons sit directly above the keyboard, and the bottom bar is hidden while typing
- Exporting a single backup and the current state works reliably again, also with large medication libraries
- No doubled spacing in calculator and picker dialogs on iPhone
- The "Add" menu in the structure view stays on screen for indented rows

## [1.13.0] - 2026-11-17

### Added

- Share several templates at once as a file, a link or a QR code
- Import with a choice: pick which templates to take over, rename each one and, for an existing name, choose between adding it as a new template and overwriting; a collection starts with nothing selected
- Undo, redo and duplicate while editing a template
- After every update the introduction shows a "New" page with the changes of the last three versions as an expandable timeline

### Changed

- Editing a function result with the pencil starts from the generated text instead of an empty field; restoring the typed text is offered below the input
- Element properties: the title format and the inline setting sit under "General" next to the switch they depend on; "Advanced" keeps only rarely used settings
- The choice whether the doctor on a scanned medication plan is added as GP or specialist is more compact

### Fixed

- Contact persons keep their role and the advance directive and power of attorney checkmarks after a restart or update
- Scanning no longer opens a second camera layer below the native scanner
- A field that is multiline and has options can be edited again
- Stable spacing under "General" in the properties on iPhone
- The medication library shows a read error instead of an empty list, and taking over the old library resumes after an interruption
- "Export all" can be imported again

## [1.12.0] - 2026-11-16

### Added

- ZOPS function: orientation to time, place, person and situation, each oriented, not oriented or not testable; the protocol line names only the deviation
- Sgarbossa criteria (Smith-modified) function: three ECG criteria for left bundle branch block or paced rhythm, positive from one met criterion; on a negative result the input sheet notes that an acute coronary occlusion is not ruled out
- EGSYS score function for syncope: six history items with points and findings in the protocol line; from 3 points a text that each template can choose
- BMI function: weight and height, BMI with the WHO class for adults
- Function configuration: a section in the element properties for settings that only a function has, including the character at the end of the line for every single-line function

### Changed

- The row format of the medication plan and contacts/doctors moved from the advanced section to the function configuration
- daisyUI 5.8.1

### Fixed

- With large text, the button rows under contacts/doctors and the medication plan wrap instead of widening the page
- Long function names in the add menu are left-aligned

## [1.11.0] - 2026-11-15

### Added

- Text for the bridge button: the bridge stores one fixed text and types it at the press of its button, without a phone; a second press cancels. It is set up through the stick icon in the header or from a case
- Bridge firmware 0.5.1: new endpoints to store, read and remove that text, allowed only while the button is held; the text is checked before storing and before every typing run (no control characters except line breaks, no command patterns); the update is delivered over Wi-Fi through the app
- Dependencies in templates: fields, sections and functions only appear during a case once a specific option is chosen in another field; up to three conditions, all of them or any one
- Conditional default values: a field can get a different default depending on the selection in another field
- Version history in the settings, built from the release notes
- The default template is set with a star per row in the template selection of a case

### Changed

- Element properties are grouped into collapsible sections: general, list options, dependency, advanced
- The "what is new" page shows the last three versions; its navigation stays visible at the bottom
- Template list: share and menu have a larger touch target
- Release notes live in one place and are the single source for the app, the release page and the website

## [1.10.0] - 2026-11-14

### Added

- Typing progress: after sending, the app shows how far the bridge has typed and the estimated time left; typing can be paused, resumed and cancelled
- Bridge firmware 0.4.0: types character by character and reports progress as numbers only, never text; new endpoints for status, pause, resume and cancel; the update is delivered over Wi-Fi through the app
- Multi-select fields: the default value can give way as soon as another option is chosen
- Selection lists: "individual" can optionally use a large text field
- The screen stays on while the bridge is typing and the progress is shown

### Changed

- Typing speed: finer steps and a faster range, 10 to 55 ms per character, default 45 ms
- Scanner: the medication plan scan starts without zoom and zooms in only after a short wait without a result
- The firmware is built path-neutral and reproducibly with arduino-pico 6.3.2; third-party notices completed
- App and bridge stay backward compatible for at least six months, documented in the API description
- Node 26 as runtime and minimum version, Android Gradle Plugin 9.4.1 and Gradle 9.6, updated dependencies

### Fixed

- Buttons on coloured notices are readable

## [1.9.0] - 2026-11-13

### Added

- FAST4D and LAMS as functions for stroke assessment: findings are entered in a sheet and the result is written as one line of protocol text; each finding comes with a short explanation
- Functions can start as "not assessed" in a template and only appear in the protocol once switched on
- Tapping a shared template link opens the app, which asks before importing; on iOS a template file can be shared into the app
- Selection lists offer "individual" as a list entry that opens the text field with the current selection
- Backups: optional automatic deletion of old backups after a period chosen by the user
- The transfer service can serve app association files configured through environment variables

### Changed

- Backup lists show the newest entries first, older ones behind "show older"
- Updated dependencies, among them Capacitor 8.6.2, Vue 3.5.45 and Vite 8.3.8; the web images use nginx 1.31
- The build scripts install with npm ci

### Fixed

- Importing with "overwrite" keeps the template's position and its role as default template
- A multi-select stays open when the default value is unticked first

## [1.8.0] - 2026-11-04

### Added

- Info tips: a small info icon next to terms and settings explains them on tap; the advanced settings show examples of the resulting protocol text
- The introduction appears once after this update and shows what is new and how a template is structured
- References to tabs show the tab's icon

### Changed

- Consistent terminology across the app and the template editor, for example section instead of container; templates and data stay unchanged
- The AI guide uses a complete standard protocol as its main example, with placeholders for dispatch codes, and explains newer options in plain language

### Fixed

- The introduction, website and guide no longer mention features that do not exist

## [1.7.2] - 2026-10-21

### Features

- PZN library: your own, self-collected library can be imported from an https address you enter (.json or .json.gz). The address is not stored and the request carries no identifier

### Changed

- The export and import controls of the PZN library are grouped in one section
- The app version check sends a fixed language instead of the device language
- iOS: the local network permission text only describes the connection to the bridge

### Bug Fixes

- After scanning a medication plan, names from the PZN library appear immediately, even with very large libraries. The automatic backup no longer runs while the scanner is open or on every app switch

## [1.7.1] - 2026-10-11

### Features

- The app shows a dialog on opening when a newer version is available in the app store; it can be postponed until the next start, hidden until the next version or turned off in the settings. The check only fetches a small static version file, without any identifier

### Changed

- Android: release builds are optimized and shrunk with R8; the mapping file ships inside the app bundle
- The privacy texts in the app describe every network connection and storage location
- The AI page and the transfer receiver page link to the imprint and the privacy policy
- Updated dependencies, among them Capacitor 8.5.3, Vite 8.3.4, Vue 3.5.43, Gradle 8.14.6 and the Android Gradle plugin 8.13.2

### Bug Fixes

- A bridge address entered without "http://" is completed automatically instead of being discarded silently
- The help text for the row separator in the template editor names the separator actually used (" · ")
- The add menu in the template editor stays within the visible area and scrolls when space is short

## [1.7.0] - 2026-10-09

### Features

- New full-screen camera scanner in the Android and iOS apps for the medication plan, medication packages and QR codes, built on CameraX (Android) and AVFoundation (iOS) with the ZXing-C++ decoder
- The scanner starts at a zoom level matched to the camera's close-focus distance and supports pinch and slider zoom, tap to focus and the torch
- The scanner screen follows the selected color theme (light/dark)
- Settings: technical scanner details (camera, resolution, zoom) can be shown for troubleshooting

### Changed

- All scans share one camera component with decoder profiles per use case; in the browser the JavaScript scanner remains
- The photo-based decoding path and the camera plugin dependency were removed
- Debug builds install as a separate test app next to the store version
- Android: Kotlin Gradle plugin 2.4.21; a build check rejects machine-learning, Firebase and similar tracking dependencies in release builds

### Bug Fixes

- Android: the camera no longer picks a fixed-focus wide-angle lens, which prevented scanning on many multi-camera devices
- Weak or poorly printed medication plans are read considerably faster

## [1.6.0] - 2026-10-08

### Features

- Manual medication entries get a PZN search field; suggestions are ranked by name and more of them are visible
- The active-ingredient strength from a PZN lookup is only applied after a short confirmation dialog
- Long option lists (16 options or more) can be searched while documenting
- The editor can insert selection options as a pasted list
- Multiple-choice fields can optionally start without a preselection

### Changed

- The doctors function is now labelled "Kontakte/Ärzte" (contacts/doctors), and its edit card starts with the role (default: doctor)
- Updated app dependencies (Capacitor 8.5.2, Vue, Vite, Tailwind, daisyUI) and closed known vulnerabilities in build tools
- Android: the build no longer bundles the Facebook SDK (the social-login plugin is limited to Google, used for the Google Drive backup), and the Gradle daemon is pinned to JDK 21

### Bug Fixes

- iOS: the app adopts the UIScene lifecycle, so builds with Xcode 27 no longer crash at startup
- Typing via the bridge uses the full timeout budget, fixing send errors on low battery
- The medication plan review list scrolls correctly, including with external scanners, and the issuing practice is part of the scroll area
- Open dropdowns appear above the following sections and end above the tab bar and keyboard
- Long template names are shortened instead of breaking the row, and the template import button uses an icon that renders on Android

## [1.5.0] - 2026-09-10

### Features

- Fields and sections can default to "not collected": individual fields and whole sections can be preset to "not collected" (UNO Reverse), which is handy for anything that is only documented in specific cases

### Changed

- The typing-speed slider now runs in the expected direction and has a clearer label

### Bug Fixes

- A running case is preserved and a storage problem is shown instead of failing silently
- Sharing text snippets and scrolling cards now behave correctly

## [1.4.0] - 2026-07-22

### Features

- Optional multiple choice for option fields: fields with predefined options can be set to allow selecting several options at once (small checkboxes, or a multi-select dropdown when there are many options); the layout stays consistent with the existing option field and existing templates keep working unchanged
- Share templates securely: protocols, blocks and text snippets can be transferred between the app, the online editor and other users via a short code, link or QR code; the transfer is end-to-end encrypted, the server only ever sees encrypted data and deletes it automatically (single read up to at most seven days). Not intended for patient data.

### Bug Fixes

- Received templates never overwrite existing ones without asking: on a name clash you are prompted instead of replacing
- Removed an unnecessary advertising-ID permission on Android
- Various stability improvements

## [1.3.0] - 2026-07-20

### Features

- Optional cloud backup of your templates, blocks and text snippets to a hidden, app-private folder of your iCloud (iPhone/iPad) or Google account (Android), with restore on a new device; backups run automatically in the background and you restore by picking a snapshot from the history
- Automatic local backups of your library that you can share and import again
- Progress indicator when saving and importing large medication-code (PZN) libraries, so the app no longer freezes

### Bug Fixes

- Never overwrite the library when individual entries are unreadable (partial corruption)
- Report errors when opening or restoring the library instead of silently discarding them
- Various stability improvements

### Changed

- Clearer factory reset that resets the app in a single step and deletes patient data first

## [1.2.1] - 2026-07-14

### Features

- Capture the medication plan with an external (HID) barcode scanner, offered as a third option in the scan dialog; scanned data runs through the same check and hand-off as a camera scan
- Tap to refocus while scanning the medication-plan barcode (Android)
- Combine several text snippets into a single free-text field instead of replacing it
- Share and import reusable text snippets
- Smart import that detects the file type and routes it to the right destination

### Bug Fixes

- Fixed overlapping rows in the multi-select snippet picker on iOS
- On iOS, only the scanner that actually runs is offered
- iPad and large-screen polish: skip button, block-library width, scan dialogs, onboarding width, body text, settings spacing and 44 pt touch targets
- Complete favicon fallbacks in the online editor (ico / png / apple-touch)

### Changed

- Secondary actions on block-library cards shown as compact icons to save space

## [1.2.0] - 2026-07-12

### Features

- Required fields: mark individual fields or whole functions as required; missing entries are summarized on the parent section, and jumping to an open item expands the relevant sections automatically
- Unified tri-state (confirmed / free text / not recorded) with a standard-text fallback now also covers select fields and calculator functions (for example NEWS2 and pack-years)
- Browser-based online editor: edit protocols directly in the browser with local storage for several protocols side by side, a version selector with matching field gating, and an optional bring-your-own-LLM assistant
- Recommendation and entry point to create templates with your own language model, on the project site and in the app's onboarding guide

### Bug Fixes

- The default protocol is reliably preselected when starting a new case
- Editor theming and utility-class fixes (including the "+" menu)
- The AI starter suggestion is phrased more neutrally so it is not misread as an instruction

### Changed

- Typed free text is preserved instead of discarded on mistypes
- Online editor layout: collapsible sidebars, a width-adjustable preview, clearer chevrons, wordmark and favicon
- Updated the UI library (daisyUI) and aligned shared dependencies to a common baseline

## [1.1.1] - 2026-07-10

### Features

- Tri-state entry for medications and doctors in the case view: confirm the standard text, type your own free text, or mark an entry as not recorded — with a configurable standard text as the fallback
- Wide-screen layouts: the editor, case view and building blocks now make better use of the available width on larger notebook and desktop screens
- Export a single template directly from its menu with a selection dialog
- Reorganized settings: an overview with sub-pages (device, medication library) and collapsible sections for rarely used options
- The editor preview can be switched between example values and an empty state

### Bug Fixes

- "Paragraph before" now takes effect on the first child of a banner section
- Several editor layout fixes: property fields no longer shift on first render, and the sticky preview switcher no longer causes a scroll jump
- The editor now hides options that cannot take effect (for example title format without a title, width without a fill character, or a field separator without children)
- A long unbroken snippet or block no longer breaks the layout on narrow screens
- Larger touch targets throughout the settings tab
- The connection indicator is now a Wi-Fi icon with a calmer, steadier state

### Performance

- Heavy full-tree preview segments are kept off the toggle path on mobile

## [1.1.0] - 2026-07-04

### Features

- Reusable building blocks: create text snippets and whole blocks, insert them into templates and cases, and share them as a file
- Score helpers NEWS2 and Pack-Years as native functions in the editor and case view (based on published tables, not a diagnosis)
- Two-step add menu in the template editor with grouped functions and inline editing; preview with example values
- Delete protection in the case view: confirmation before removing entries plus a reset-all action
- Medication library with dose strength as a dedicated field and card-based maintenance
- AI-assisted template hint in the editor and on import; adaptive bridge polling with a tappable connection indicator
- Self-contained AI documentation with version gating; generated protocols import directly into the app

### Bug Fixes

- File export now opens the native system share sheet
- Pack-Years rounds to a whole number
- Multi-line snippets insert without loss; empty snippets can no longer be selected
- A cleared inventory row is no longer removed without confirmation

## [1.0.0] - 2026-06-27

### Features

- First stable release: consolidated v1 protocol model, native iOS and Android apps, and the template-editor and case workflow

## [0.2.0] - 2026-06-21

### Features

- Release 0.2.0

## [0.1.2] - 2026-06-18

### Documentation

- Add git-cliff CHANGELOG

### Features

- Native debug symbols, privacy summary, protocol-core package and version 0.1.2

## [0.1.1] - 2026-06-18

### Bug Fixes

- Splash/edge-to-edge, scanner default and version 0.1.1

## [0.1.0] - 2026-06-17

### CI

- Add security checks for tracked content and configuration
- Harden pattern matching, add selftest and hook setup script

### Chores

- Drop firmware-artifact test and unfinished license-compliance CI
- Remove internal app store listing doc from public repo
- Drop obsolete allowlist entry for removed app store listing doc

### Documentation

- Clarify optional PZN manifest check in security policy

### Features

- Initial open-source release
- Fetch medication dictionary from the project website
- Remind about newer PZN dictionary versions and normalize lookup keys
- Personal local PZN library and v1 application snapshot
- Native Android Data-Matrix scanner and v1 snapshot
- PZN library, app signing config and version 0.1.0

### Tests

- Cover PZN normalization and medication-plan parsing


