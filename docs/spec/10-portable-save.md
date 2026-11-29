# Portable saves

## Player workflow through the Esc menu

The player can press Esc while walking, driving, or riding as a passenger. The game pauses after the current simulation tick. The Russian menu includes «Продолжить», «Сохранить игру в файл…», «Загрузить игру из файла…», «Настройки», and an exit option that warns about unsaved progress. The English labels are Resume, Save game to file…, Load game from file…, and Settings. Save and load are available directly from the pause menu. Players without a keyboard can use the pause button.

On GitHub Pages, the save button triggers the normal browser download of the file. The player receives a portable document in the downloads folder or selects a location in the system dialog. In the next session, in another browser or on another computer, he opens "Load game from file...", selects this document, sees the location, time and version, then continues from the same state with the same edition of the world available. For another release, a confirmed migration is possible, if provided. The loading menu is also available on the title screen before creating a new world. The work does not require an account, server access to the disk or connection to a cloud service.

When the game has captured the mouse, the browser can handle Esc itself and release the pointer. Subscribing to pointerlockchange pauses the active game once. In normal mode, pressing a key gives the same result. A double event does not immediately close the menu that opens. When focus is lost, clear the state of keys and axes. Resume pointer capture only when the user clicks Continue. To prevent capture, leave the menu and alternative view available. [Pointer Lock](https://w3c.github.io/pointerlock/).

## Portable file format

The proposed extension is .nsk-save.json. It is stable and does not depend on the choice of the final title of the game. The default name includes the game location and local save date, without characters that are not allowed by Windows. The extension and text of the name help the player find the file. Authentic verification is based on content. The save represents UTF-8 JSON, the novosibirsk-world.save format identifier, the integer version of the schema, and the content release identifier. The first limit size is 8 MiB, to be specified after measuring the scenarios. Old files must be read by the schema version, even if the user has renamed the extension.

| Field or group | What to save | What to check when reading |
| --- | --- | --- |
| Format and version | Identifier, schemaVersion, worldRelease, rules version, UTC time | Known pattern or proven migration, compatible world available |
| State of the World | Positive or zero clock, PRNG version and generator status, game date and local time, weather, weather transition, and for the full version also the status of accumulated snow and melt water | Numbers are finite, ranges are permissible, transition repeats from the same phase |
| Character | Region ID and anchor version, cell and local meters, height, orientation, camera position, travel mode | The point falls into an accessible sector, the surface or the correct place in transport is accessible to the person |
| Car | Vehicle ID, position, speed, body orientation, current gear, driver's seat | There is only one control owner, the road segment exists, the new cycle continues without a jump |
| Passenger and scheduled trip | Mode of transport, route, route variant, direction, trip ID, position along the segment, next stop and door phase | The character is secured in the desired carriage or cabin, boarding is not repeated, the next exit leads to the same point |
| World changes | Changed persistent entities, active near flow and queues, delayed events over time | IDs are unique, links exist, no completed event is applied twice |
| Progress and settings | Player's own progress, language and availability. Save quality settings separately as device preferences | Importing on a weaker laptop retains control and language and applies its secure graphics profile |

When transferring a save from a summer MVP, where only the time of day was specified, use the documented summer date of the corresponding version of the world. Show this date before import confirmation. In the full game, restore the state at the saved beat, including the autumn-winter transition or spring thaw. Winter street design, operating routes and the physical condition of the surface are determined by one calendar.

Unmodified buildings, open street images, atlases, decoders, and geometry from the world release are not saved to the save file. For a reproducible long-distance flow, fixed rules, time, the state of the generator and accumulated differences are sufficient. One initial seed after a long game does not replace the current state of the generator. On the first passenger service, test saving between stops, while parked, and after the doors begin to close.

## Export on a static site

A pause ends the recording of the current simulation tick and freezes the simulation. Writing a file should not advance game time. The serializer collects an independent snapshot, checks integrity and creates a Blob with type application/json. The download button uses a short-lived object URL and a download link. When doing asynchronous provisioning on Safari, show a separate ready button so that the download action is an explicit user gesture. The name is suggested to the browser; the final choice of folder and name remains with the browser. The object URL is released after use; revoking it too early may disrupt the download. [File API](https://w3c.github.io/FileAPI/) · [load files in HTML](https://html.spec.whatwg.org/multipage/links.html#downloading-resources).

The interface message differentiates between preparing and transmitting the file to the browser. The site does not receive reliable confirmation that the user left the file on the disk. IndexedDB autosave continues to work regardless. If local storage is disabled, export to a file remains available. If the export fails, the game and the previous slot remain in their original state, and the menu prompts you to try again.

## Import, compatibility, and recovery

The standard local file selection uses input type=file. The accept attribute assists the user; the size and format are checked by the program before application. After canceling the dialogue, the player's position and slot do not change. The same file can be selected repeatedly. First check the size in bytes, read the contents, parse the JSON, check types, array and string lengths, coordinate ranges, versions and referential integrity. Only the described fields are retrieved from the input. The save does not select remote game package URLs and does not contain executable commands. [Select file, HTML standard](https://html.spec.whatwg.org/multipage/input.html#file-upload-state-%28type=file%29).

Loading should be performed in an intermediate state. The compatible world and nearby collisions must prepare before changing the current session. The preview shows the city, region, game day, mode of transport and migration status. Once confirmed, atomically write the new and backup slots in a single transaction, then activate the prepared state. On a device with disabled IndexedDB, separately offer temporary loading into memory. Format errors, lack of space, inaccessible area, or newer unknown layout will not erase the current save. [IndexedDB Transactions](https://www.w3.org/TR/IndexedDB/#commit-transaction).

If the new release has changed the base, the migration table matches persistent IDs. When an old service option disappears, offer a compatible version of the world if there is an available package, or explicitly indicate at which stop the passenger will be reinstated. Complex rollback cannot be performed covertly. In the desktop version, the same format is processed by the same validator. To write to the selected file, use a temporary file next to the target file, flush the write and replace the target file. Check for canceling dialog, inaccessible folder and overwriting existing file. [Tauri Dialog](https://v2.tauri.app/reference/javascript/dialog/) · [Tauri File System](https://v2.tauri.app/plugin/file-system/).

## Cross-client acceptance checks

| ID | Actions | Acceptance condition |
| --- | --- | --- |
| SAVE-01 | In Pages, open Esc, save at the monument, clear site data, open the game again and select the downloaded file | There is a non-blank document on disk. The same release restores the position to 0.1 m and the camera direction to 1° |
| SAVE-02 | Transfer a file from Chromium to Firefox to another profile, then to the installed version of Windows and back | Time, player mode, persistent IDs and next stop are the same, even if the graphics quality and resolution differ |
| SAVE-03 | Save on the go in a tram and metro train, close the game, import on another device | The passenger remains on the same service and direction and gets off at the next platform or stop. The restore creates no duplicate character |
| SAVE-04 | Cancel selection, open truncated file, another game file, document of unknown version and file over limit | The original world and slots are preserved, the explanation is available in Russian and English, reselection works |
| SAVE-05 | Disable IndexedDB, abort tile loading, repeat after network restoration | Explicit export works. Unsuccessful import can be canceled, and the allowed temporary session is loaded without losing the valid position |
| SAVE-06 | Test Esc and mouse re-capture in Chrome/Edge, Firefox and Safari on macOS. Download and reselect the real file | One pause opens, browsers produce a readable file, returning control requires an explicit continuation |

The first web prototype of the P1 is being delivered with the export and import of the pedestrian position through the regular menu. Add a car to P2, a passenger service to P3, and both directions of transfer between clients. Laboratory restoration of an object from memory without actually downloading and reselecting the file does not satisfy SAVE-01.
