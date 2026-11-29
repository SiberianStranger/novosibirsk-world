# Передача P1 / P2

## Unreleased compact delivery

The final client accepts the original cell packages and the compact format. Both corridor variants loaded in the actual TypeScript fixture and had identical decoded cells and road graphs before and after repacking. The north startup JSON is 5.42 MB, and the south startup JSON is 4.10 MB. TypeScript, Vite, both build inventories and all 39 fixed-step tests passed. See [startup measurements](../../docs/research/corridor-delivery.md). The two original geographic checkpoints are followed by the shared client, type and package updates in this worktree.

## Unreleased north corridor

The independent worktree now covers the Gagarinskaya exit 4 approach and Kalinina Square. The 241-cell map retains the whole 178-cell south revision and its destination route. The separate north route covers 3,369.97 m. The fixed-step suite passed 39/39, including both northern sidewalks, a portable save at each marker and driving across the former north edge. June building heights and open photo references are documented in the [north corridor report](../../docs/research/kalinina-corridor.md). An April height archive has not been located.

## Unreleased south corridor

The worktree now covers the Rechnoy Vokzal exterior and Mikhailovskaya Embankment. The 178-cell mask preserves the previous 120 cells. The measured compatibility check retained every previous feature ID, portal ID and directed road edge. The fixed-step tests cover the south seam, exterior save positions, river collision and the mapped bridge, with 39/39 passing under the supervisor. See the [south corridor report](../../docs/research/river-station-corridor.md) for the exact source evidence and the remaining vertical and client-rendering limits.

## Unreleased station and eastern corridors

This isolated worktree extends the 0.3 sources from `30e9103`. The district now reaches Novosibirsk-Glavny, the State Circus, Central Market and Aura. It retains the 54 prior cells and their IDs. The four new packages contain another 66 cells. `data/derived/p2-world.md` lists all four pinned input hashes, and `docs/research/destination-corridors.md` records the source checks and route measurements. The original 0.3 release worktree and artifacts are independent of this change.

The city import, 2GIS comparison and public photo checks completed locally. All 39 local game tests passed. The fixture covers the old metro save, the four new sidewalk approaches and the former west boundary crossing under vehicle controls. TypeScript and Vite built successfully and the CI inventory verified 99 web files. The full rendered trip and building silhouettes still need browser and Windows acceptance. The river and Kalinina Square stay in the next corridor queue.

## Выпуск 0.2.1

На main отправлен e0bcf00. GitHub Pages уже опубликовал игру 0.2.0, SHA-256 публичного index.html совпал с проверенным дистрибутивом. Два прогона показали одинаковую ошибку языка при возобновлении автосохранения, поэтому тег v0.2.0 и старый P1 остаются в истории. Исправление хранит выбор языка независимо от момента завершения записи IndexedDB и применяет язык файла при явном импорте. Тест дополнительно переключает его на титульном экране. Выпуск Windows и обновление Pages теперь готовятся под номером 0.2.1.

Восстановление 0.2.1. Игровой исходник зафиксирован тегом 5778a014b866f0c24a16ea0c76ece61c611790a2. WebGL2-проверки прошли в заданиях 46209150758 и 46209163915. В docs/play установлен полученный артефакт. Все 50 публичных файлов проверены через анонимный HTTPS по SHA-256, всего 4 988 268 байт. Локальное свидетельство лежит в local/qa/release-0.2.1/pages-proof.json. ZIP первого Windows-задания собран, состав и суммы совпали; проверка управления WebView2 не обнаружила цель. На удалённой Windows повторно запускается двоичный файл из того же тега с тестовым драйвером из 8e33cd1. Идентификатор задания 46210692351. После проверки опубликовать архив и сумму, внести размер и SHA в реестр. Причина сбоя ноутбука хранится в local/incident/2026-11-29/incident.md.

Проверки Windows 46212071544 и 46212669428 подтвердили запуск EXE без сети, прогулку, паузу и открытие диалога сохранения. Сбой теста в SetFocus вызван обращением к самому диалогу. Драйвер теперь выбирает редактируемое поле по типу и доступности ValuePattern. Проверенный по составу пакет сохраняется в черновике до испытания диалогов. Публичность выпуска проверять отдельно.

## Приоритет публикации после второго перезапуска

Зафиксировано 29 ноября по Москве. Владелец просит выпустить игру сейчас и обновить README, CHANGELOG и дорожную карту. В 02:29:08 МСК Codex не смог выделить 128 МиБ, перед этим зафиксирован отказ GPU-процесса. Контроль локальных дочерних задач не защищал родительское приложение. После восстановления нет активных субагентов или архиватора. До завершения выпуска не запускать локальные браузеры, конвертеры, архиваторы и массовую обработку фото. Тяжёлая сборка и проверка — на GitHub.

Игра как публичный артефакт из commit f73e236b48c776bfe40f2f2cc4af27347b001154 прошла CI 46198438788, 50 файлов скачаны в docs/play и побайтово проверяются по local/qa/gh-f73e236/web-manifest.json. Предыдущий запуск не дошёл до публикации main: в индексе оставались проверенный дистрибутив и Windows smoke workflow. Причина отказа git diff --check — пробелы в сгенерированном Vite/Three.js JS, который публикуется без изменений относительно проверенного артефакта. Дальше: проверить содержимое индекса по SHA, добавить ROADMAP, обновить пользовательские документы, fast-forward main, поставить новый тег, создать черновик и прогнать Windows job на том же commit. Опубликовать черновик только после проверки ZIP, SHA и реального запуска EXE. Прежний P1 ZIP сохранён отдельным именем.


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
