# Release handoff

## Integration in progress for 0.5.7

The 0.5.7 worktree starts from published 0.5.6. The new source joins individually calibrated vehicles, the mature player's cabin poses, Mi-2 handling and airborne release, historical route 13, separate terrain and bridge supports, and the next central and waterfront detail passes. Use the [0.5.7 acceptance table](../../ROADMAP.md#acceptance-for-057) to track the work until exact integrated verification.

## Published 0.5.6

Source tag `v0.5.6` resolves to `870d0a5a4b4f4d8a722d68fa17b96f52faee45d2`. The tagged source passed 240 unit tests, 25 browser scenarios and three mapped driving routes. Close views include the rooftop exit, the station forecourt and both new metro halls. The local viewer, asset conversion pipeline and survey tools have their own launch and verification paths. [Source checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/47490165184) · [Acceptance and limits](../../ROADMAP.md#acceptance-for-056).

The browser and Windows launchers use the same 4,478 checked web files. Anonymous HTTPS verified every Pages file and the complete public Windows ZIP. The Windows runner then started offline and worked through native save and restore dialogs, checking the restored position and heading with a second export. [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.6) · [Release ledger](../releases.md).

## Published 0.5.2

Source tag `v0.5.2` resolves to `607e3f50f1dedec14593c402bd08040b11fa71e0`. The exact source passed 149 unit tests, three complete GIS driving routes, and eleven Chromium scenarios. A second attempt passed the live-traffic takeover scenario after the first reached the red-light queue late under software rendering. Normal play confirmed street recovery, a moving bonnet squat, a takeover from the driver’s side, uninterrupted bus travel, and a full metro journey with a left arrival and right departure visible to a stationary platform passenger. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46526001951) · [Changelog](../../CHANGELOG.md#052--street-movement-and-transit).

Pages deployed `74fc34bd2b1cf117ed5a6eb6a13f97e1b48b64a5`. Anonymous HTTPS matched all 4,231 files and 169,321,414 bytes from the hosted game artifact. The versioned entry script has SHA-256 `489a7e87dfc27bf3f5007ce9aa9853d00a7e9d0b270a50775fb692d591d87cf1`. Windows includes those same browser files and starts offline with the packaged WebView2 runtime. Anonymous HTTPS verified the 643,386,440-byte ZIP with SHA-256 `01829f9cbcf7ccf3c7d34a2c1247e9c5ee689332ec0ef517235b639d7ea2f90c`. The native-dialog check exported a save and imported an English save on a real Tatarsk street before confirming position and heading by exporting again. [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46529964109) · [Windows ZIP and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.2) · [Independent Windows checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46529976761).

## Published 0.5.1

Source tag `v0.5.1` resolves to `44b05eee1737f66201dbaeede86f792ce97ee494`. Rapier 0.21.0 runs the regular city. Nearby cars, buses and the player's capsule share a 120 Hz world. Vehicle checkpoints preserve native pose and linear and angular velocity. The shipped geography, metro stations and transparent train-window assets come from 0.5.0. [Game verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46486306143) · [Physics measurements](../../docs/research/city-rigid-physics.md).

The hosted checks passed 109 unit tests, three GIS driving routes and nine browser scenarios. The ordinary-game suite verified the northern bypass deck, vehicle impact and audio, Opera House stair and door collision, running onto the parked bonnet and restoring it, seven oblast checkpoints, and complete bus and metro journeys. The player uses a single physical capsule. [Acceptance and limitations](../../ROADMAP.md#acceptance-for-051).

The public Pages build at `6bce4fa2589adb55d32af82e99e04ed59b8822e6` matched all 4,230 files and 168,797,234 bytes of the tested artifact over anonymous HTTPS. The Windows installer-free ZIP contains the same payload and starts offline. The independent download verified all 642,968,175 ZIP bytes with SHA-256 `f779378527f0fcf2e899d89a6632020231529fba8e27a1120a6595028b799da0`. It exported a save, restored the English game at the real Tatarsk street checkpoint and verified the imported position and heading with a second native export. [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Public Pages hashes](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46492849416) · [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.1) · [Public Windows checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46490022716).

## Published 0.5.0

Source tag `v0.5.0` resolves to `6a3e6810ca48ff3dc432a0bbbbdbc9f53a3d2407`. The 1:1 world has 43,443 terrain addresses, retains the earlier central district and saves, and includes an uninterrupted 240.506 km mapped street path from Kargat to Kamen-na-Obi. The release adds a bidirectional metro journey, separate station halls, accessible entrances, coach and bus-window views, and localized journey guidance. [Regional streaming](../../docs/research/oblast-streaming.md) · [Station research](../../docs/research/metro-stations.md).

The source passed 98 unit tests, three complete driving courses and eight Chromium scenarios. The final seven-town run sampled 1,333.86 MiB peak complete Chromium-tree PSS on the hosted Linux runner. The published web content derives byte-for-byte from the tested artifact (4,228 files, 164,422,674 bytes). Windows x64 uses that same content and the fixed WebView2 runtime. The verified ZIP is 641,297,389 bytes with SHA-256 `3daed172653412a282879f619fe3b070b374569f4511ef2869e97a7c04e56276`. [Game verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46387795554) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46389479917) · [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.5.0).

The anonymous public checks verified every web file and the complete Windows ZIP. With the extracted WebView2 runtime blocked from the network, the second Windows check exported a Russian save, loaded an English save on a real Tatarsk street, and verified its position and heading by exporting again in the same session. [Public Pages checksums](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46392968160) · [Public ZIP and native dialogs](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46396448161).

## Published 0.4.1

Source tag `v0.4.1` resolves to `ee09632fa07c6a2b994717c18e8cc0675f8e1aa5`. The map covers 259 connected cells and 16.97 km². The new connector completes the Krasny Prospekt route from the centre past Alexander Nevsky Cathedral and adds the parallel Fabrichnaya Street approach past the river port to Gorodskoye Nachalo Park. GitHub passed the map check, all 80 unit tests, both complete GIS circuits and six Chromium scenarios. The checks cover reciprocal collisions, repeated bus and car departures, two crosswalks, stairs, a bonnet jump and file restore, road and footstep audio, high-speed atlas movement, survey pixels, and loading from a cold or warm browser with recovery from a failed request. [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313036546).

Pages serves the same 111 files and 16,601,222 bytes as the tested artifact. The Windows ZIP contains the exact web payload. It passed standalone startup with WebView2 offline, and a separate runner verified all 494,720,461 bytes over anonymous HTTPS and repeated startup. [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Pages deployment](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313655610) · [Windows packaging](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313597585) · [Public Windows verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46313927304) · [Release ledger](../releases.md).

## Unreleased southeast connection and right bank

The former Krasny Prospekt break near Sverdlova Street is closed by six new cells. The separate right-bank pass adds twelve cells, connects both sides of Fabrichnaya Street and places Atlas markers at the cathedral and Gorodskoye Nachalo Park. The 259-cell output retains previous features, portals, save anchors and routing fixtures. The importer preserves public OSM building-part roles alongside their original height records. The GIS and targeted fixed-step checks passed for both passes. The 259-cell build has a June 2GIS footprint and nominal height comparison for eight buildings and two visually confirmed cathedral street references. See the [southeast connection](../../docs/research/river-station-corridor.md#krasny-prospekt-connection) and [right-bank report](../../docs/research/right-bank-corridor.md).

## Published 0.4.0

Source tag `v0.4.0` resolves to `84351e19e781724163fe2362008c0d39e3176f57`. GitHub Actions passed the geography check, unit tests, build, both complete GIS circuits and all five Chromium scenarios. The browser driving run measured footstep, engine, braking and impact output, and restored the exact saved car checkpoint before the next simulation tick. The survey run rendered three distinct views. [Source tag](https://github.com/SiberianStranger/novosibirsk-world/tree/v0.4.0) · [Game checks](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46294484951).

The browser deployment at `3c0e9599ae4e29284e9260ec5e63f348621a9a7a` matched the tested artifact on all 107 files and 15,969,402 bytes over anonymous HTTPS. The public game includes the reviewed indigo polo in all three avatar detail levels. Local evidence is in `local/qa/release-0.4.0/pages-proof.json`. [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Pages deployment](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46295400984).

The Windows packaging job verified the same 107 files in the portable ZIP. It ran the extracted game with the packaged WebView2 runtime offline, entered the walking scene and paused. Package size, checksum and public verification are in the release ledger. [Windows release](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.4.0) · [Package verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46295276183) · [Release ledger](../releases.md).

The published 241-cell corridor covers 15.79 km². It reaches Novosibirsk-Glavny, State Circus, Central Market, Aura, Rechnoy Vokzal, Mikhailovskaya Embankment, Gagarinskaya exit 4 and Kalinina Square. The connected mask preserves the prior cell IDs and save coordinates. Six traffic lanes carry 43 cars, with the new perimeter governing where they enter and leave. The client uses the compact geometry and pavement records during startup. [Map and source hashes](../../data/derived/p2-world.md) · [Startup measurements](../../docs/research/corridor-delivery.md) · [North corridor and June heights](../../docs/research/kalinina-corridor.md) · [River corridor and terrain limits](../../docs/research/river-station-corridor.md)

The Chrome extension was used for live sightline checks at the main station and Kalinina. Track each camera separately, with year, position, heading, pitch and field of view. Reference images and archive data are private. See local evidence in C:/!Claude/NovosibirskCentralExtension/local/screenshots/northern-station-owner-views. Satellite Survey now has a compact Russian GUI, Russian instructions and map-guided selection with a 1 GB per-zone cap. The standard panorama importer alone cannot capture a sphere. Verify source-specific traversal and record actual image counts.

# Game delivery handoff

## In development after 0.3.0

The working tree adds a 1.06 m ground jump and allows a running jump onto a slow ambient car's bonnet, then onto the roof. The player follows the car's local frame until jumping off or losing footing. A saved contact with an ambient car restores as a fall from the same position and height. The route regression uses the production ambient traffic solver. [Behaviour and checks](../../docs/research/traffic-riding.md)

## Published 0.3.0

The browser and Windows editions were published on November 29, 2026 from source tag `v0.3.0` at `5c00d921dd592eb154fdb331d40d760a2b044a75`. The hosted checks passed both fixed-step road circuits, Chromium startup, gameplay and file save/import, P2 streaming and handbrake checks, and the bus and metro journeys. The exact 95-file browser artifact was installed in `docs/play` at `b841bc4bd5fb737a4791b2d70c8ebab2a2fe961f`. Anonymous HTTPS matched all 95 hashes and 7,520,296 bytes. The local evidence is in `local/qa/release-0.3.0/pages-proof.json`. [Public game](https://siberianstranger.github.io/novosibirsk-world/play/) · [Browser and route verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46273354327) · [Pages deployment](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46273696761).

The Windows job verified the same 95 files inside the ZIP and launched the extracted executable offline. It entered the walking scene and paused. The separate native picker check is outside the release smoke. Version 0.2.1 remains publicly listed. [Windows verification](https://github.com/SiberianStranger/novosibirsk-world/actions/runs/46273637978) · [Download and checksum](https://github.com/SiberianStranger/novosibirsk-world/releases/tag/v0.3.0) · [Release ledger](../releases.md).

## Earlier public builds

Version 0.2.1 was published for browsers and Windows on November 29, 2026. The browser artifact for source revision `5778a014b866f0c24a16ea0c76ece61c611790a2` was verified over public HTTPS against all 50 file hashes. Local evidence is in `local/qa/release-0.2.1/pages-proof.json`. The Windows checks confirmed offline startup, entering the walking scene, and pause. Automation of the native file picker did not complete. Browser save and import were tested. [Release and checksums](../releases.md).

Version 0.2.0 remains in the repository history. Its Windows draft was superseded by the 0.2.1 language persistence fix. The original P1 Windows ZIP retains its separate name. The workstation failure record is in `local/incident/2026-11-29/incident.md`. Release builds and interactive checks use GitHub-hosted runners when local admission is unavailable.


## Текущая смена

**Обязательное чтение:** [База методов и инструментов](../methods.md). [Направления, артефакты и очередь работ](workstreams.md). Открыть саму карточку каждого смежного исследования, реальные файлы реализации, локальные фото и отчёты тестов. Владелец поручил завершить P2 и при возможности P3 за автономную сессию, переработать загруженные ресурсы и детализировать отмеченный центр. Это указание новее старой очереди P1 ниже.

**Решение владельца.** Название игры — Novosibirsk 1:1 — Siberian Kino. Программирование и публикация первого участка разрешены. P1 представляет летнюю площадь Ленина в масштабе 1:1. В последующих этапах сохраняются вся согласованная агломерация, смена сезонов в полной версии, городской транспорт с посадкой пассажира, область и архитектура будущей сетевой игры.

**Код и данные.** TypeScript, Three.js r180 и Vite собирают apps/web в docs/play. Данные P1 лежат в apps/web/public/world. Для Windows используется WebView2 с WinForms и автономным комплектом. Вход в метро и проезжающие машины относятся к уличной сцене P1. Вождение и пассажирская поездка запланированы в P2 и P3 соответственно.

**Проверки.** npm test проверяет реальное состояние карты и форматы сохранений. В tools/lab находятся последовательные проверки через Chrome, включая экспорт файла, импорт после очистки данных сайта и маршрут по трём ориентирам. Графическую нагрузку измерять на реальном адаптере и отдельно указывать частоту кадров, время кадра, разрешение и условия запуска. Скриншоты оставлять в local/screenshots. Перед повторным запуском проверить свободную память.

**Источники.** В docs/research документированы сверка участка с 2ГИС по исходным файлам, поадресные серии домов, превью строительных и транспортных моделей, реальные фото и способы сопоставить панорамные ракурсы. В local/research/pastvu хранится отдельный архив с собственным журналом; фактические результаты смотреть в манифесте на текущую дату. Состояние архиватора и результаты ручной классификации не выводить из старой передачи. Данные с неустановленными правами остаются в исследовательском хранилище.

**Восстановление.** Перечитать все главы docs/spec, реестр требований, журнал решений, CHANGELOG, последние сообщения владельца и актуальную зарегистрированную передачу. Проверить ветку, HEAD, опубликованный релиз, процессы и активные поручения. Формат спецификации — Markdown и веб-публикация.

**Правила при следующей итерации.** Игрок видит «Оперный театр». Для UI использовать ai-writing-tells, лицензии показывать в титрах. Для сложной геометрии разрешён один специалист Astra одновременно, ведущий сам проверяет модель. Фотографии и сцены просматривать на ноутбуке по очереди. Не переносить диагностические снимки в публичный репозиторий.

**Дальнейшая работа.** Уточнить силуэты по сопоставимым ракурсам, отличая значения камеры из источника от подбора. Сохранять ограничения художественной и аппаратной приёмки. Следующий игровой этап по спецификации — кварталы, первый управляемый автомобиль и перекрёсток.

## После перезапуска 28 ноября

Приоритет владельца — расследовать зависание, сохранить постоянные правила и продолжать работы последовательно. Регистрация стадии P0 в старой передаче устарела. Локальная версия P1 и автономный ZIP уже существуют; наличие опубликованной игровой версии нужно сверять отдельно с удалённой ревизией.

События Windows 2004 от 17:07, 18:58 и 19:04 МСК подтверждают исчерпание commit. В журнале Codex к 19:14 отмечена утрата app-server, новый процесс создан около 19:52. Единственный виновный процесс или агент не установлен. Перед тяжёлым запуском обязательны два разных измерения: доступная физическая память и запас системного commit. Надзор за всем деревом процесса должен продолжаться во время работы.

После перезапуска оркестратор показал только ведущего. PastVu с прежним PID 37328 пережил перезапуск, затем штатно завершился по .stop. Архив содержит 1259 объектов, включая 5 рисунков. Очередь, оригиналы и разметка сохранены. Файлы исходника мужчины и подстанции лежат локально. Бежевая одежда отклонена; принятой замены в этой передаче нет. Общий курсор и активный Chrome не использовать.

Обратная связь по тестированию Windows: стрелка карты должна показывать направление тела, нужен зум колесом, прыжок и отдельный спринт приблизительно на 15 секунд. Переслушать дорожный фон. Проверить подробные модели Оперного театра, сопоставить фасад, купол, карниз, капители, мощение, фонари, скамьи и клумбы с новыми референсами. Снимки владельца сохранены в local/screenshots/playtest-feedback-20261128; расположение и высоты без источника считать оценочными.

Подтверждённые меры: старый архиватор и сервер QA остановлены, SQLite quick_check прошёл. Ограничитель tools/lab/host_budget.py и штатные точки запуска подключены на этой машине. Полное локальное расследование — local/incident/2026-11-28/incident.md, общие решения — knowledge/decisions/0003-workstation-admission.md. Зафиксированные 679 МиБ RAM и 1 622 МиБ запаса commit закрыли допуск к тяжёлой сборке. Стрелка карты исправлена в исходнике apps/web/src/atlas.ts и использует yaw персонажа. Перед проверкой в игре необходим новый разрешённый build; в прежнем ZIP исправления нет.
