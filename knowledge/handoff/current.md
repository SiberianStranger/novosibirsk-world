# Release handoff

The public browser and Windows 0.3.0 release passed both driving circuits, passenger routes, Chromium controls, and an anonymous download and offline launch of the Windows ZIP. See [release records](../releases.md). The pending release adds moving-car jumps, bus passenger and driver doors, the chase camera, street labels and dashboard, park paths, canopy and Opera roof materials.

The 241-cell corridor is integrated on `main`. It reaches Novosibirsk-Glavny, State Circus, Central Market, Aura, Rechnoy Vokzal, Mikhailovskaya Embankment, Gagarinskaya exit 4 and Kalinina Square. The connected mask preserves the prior cell IDs and save coordinates. Six traffic lanes carry 43 cars, with the new perimeter governing where they enter and leave. The client uses the compact geometry and pavement records during startup. [Map and source hashes](../../data/derived/p2-world.md) · [Startup measurements](../../docs/research/corridor-delivery.md) · [North corridor and June heights](../../docs/research/kalinina-corridor.md) · [River corridor and terrain limits](../../docs/research/river-station-corridor.md)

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
