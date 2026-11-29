# Verifying the game camera with street panoramas

Goal: compare the view of Lenin Square in Novosibirsk with the game camera. It is advisable to see the Opera and Ballet Theater and the monument to Lenin in the frame. Panorama shots are only saved in the `local/screenshots/panorama/` with the original logos and captions. Do not cut out protected tiles, publish pictures, or transfer them to game materials.

## Reference links

- [Yandex Maps, requested point](https://yandex.ru/maps/65/novosibirsk/?l=stv%2Csta&ll=82.9208%2C55.0301&panorama%5Bdirection%5D=90%2C0&panorama%5Bpoint%5D=82.9208%2C55.0301&z=17).
- [Google Street View, requested point](https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=55.0301%2C82.9208&heading=90&pitch=0&fov=90).

The coordinates 55.0301, 82.9208 and the direction 90° are specified for search, and not confirmed as a panorama point. Services can select an adjacent panorama or change the direction. The actual view parameters must be read from the available link or interface; Mark unavailable values as unknown. The height of the camera above the ground has not been established.

## Protocol

1. Open one link in a separate browser window with a fixed content size. Wait until the download is complete and manually configure the composition. Do not cover logos and signatures.
2. Record the actual address and date of viewing. Separately write down the panorama ID, latitude and longitude, direction, tilt and horizontal viewing angle, if they are confirmed by the interface or address. Do not replace unknown parameters with requested ones.
3. Save the full frame of the window to a local folder. Record the size of the viewport and the boundaries of the panorama itself, including the interface panels. For the game camera, indicate the same boundaries or describe the transformation; The watermarks of the original frame are preserved.
4. Close the window before opening another service. If there is an error, save a local error frame and write down its text. Do not bypass locks or access restrictions.
5. Match objects, horizon and building silhouette with the game frame. Indicate discrepancies and level of confidence. Fix the height of the game camera, if known, separately from the unknown height of the panorama camera.

## Test result November 28, 2026

Chrome, separate sequential launches, viewport 1280×720, device scale 1, no cropping. The footage and script are only saved in the local folder `local/screenshots/panorama/`.

- Yandex: for a request with point 55.0301, 82.9208 and direction 90°, the server returned a page with the text `limited`. The panorama did not open. The camera ID, shooting coordinates, direction, tilt, viewing angle and height have not been confirmed.
- Google: a request to the same point with a direction of 90°, an inclination of 0° and a field of view of 90° was redirected to an address with coordinates 55.0301323, 82.9207764 and identifier `CIHM0ogKEICAgIC8pN-4HA`. The interface said, “There are no Street View images here,” while showing a blurry overhead view. The street view of the theater and the monument was not obtained. The address does not confirm the location of the street camera or the suitability of the specified identifier for such a match; The actual direction, tilt, viewing angle and height of the camera are not determined.

Comparison with a game camera is not yet possible: no suitable street footage has been obtained. Requested coordinates and parameters should not be transferred to the game as shooting parameters.

## Re-checking road points

Coordinates calculated from EPSG:32644: E=622733, N=6099852 corresponds to 55.030328986, 82.920218219; E=622758, N=6099852 corresponds to 55.030322817, 82.920609111. In Google Maps with an English interface and a Street View request, `No Street View imagery available here` is shown for both points. The full error frames from the 1280×720 viewport are in the local folder only. Panorama IDs have not been confirmed.

Normally opening `yandex.com/maps` also returned `limited`. The GET relay authorized by the owner returned 443111 bytes of HTML with characteristics of a Yandex Maps page without the line `limited`; The script did not report the upstream status. The presence of HTML does not confirm the loading or display of the panorama. The GET relay does not provide an interactive browser. The connected browser tool on the Russian network was not found in the available set. No public verified ID of a matching panorama was found for this check.

## Russian client verification

The SSH settings contain the alias `hermes`. Skill `ru-sites-access` describes Hermes as a Russian server. A connection test with `BatchMode=yes` and a timeout limit of 8 seconds failed the connection at the local entry point. The remote system was not reached; The remote browser and SSH tunnel did not start. The Yandex Maps HTML received earlier contains a panorama loader, but the verified area panorama identifier was not found in it. The GET relay itself is not an interactive browser or SOCKS server.

## Confirmed panorama of the square and an alternative source

In the public [card of Lenin Square on Yandex Maps](https://yandex.com/maps/65/novosibirsk/geo/ploshchad_lenina/1520636880/panorama/) there is a standard miniature with the identifier `1568388058_680808663_23_1584674100`. The thumbnail parameters `azimuth=-86.86141850685918` and `tilt=1` are relevant to her request. Coordinates 55.030148, 82.921283 refer to the area card. The card metadata indicates a separate ground survey point 55.030140, 82.921537 and direction `[-86.86141850685918, 1]`. Opening the card and trying to navigate directly to this ID in Chrome returned HTTP 429 with the text `limited`. Response snapshots `yandex-square-card.png` and `yandex-square-id.png` are saved locally. The regular gallery [360Cities](https://www.360cities.net/image/--novosibirsk-2) returned HTTP 403 with Cloudflare check.

Confirmed the SSH route for Hermes through the local entry point to the corporate virtual machine. There was no listener for this input. The local SOCKS port of the individual Amnezia client was also not listening. The Yandex panel has a standard procedure for opening a thumbnail and selecting a coverage area when the connection allows you to load the interface. [Yandex Maps Instructions](https://www.yandex.ru/support/maps/ru/concept/panoramas.html)

The public tour [“Novosibirsk 360°” around Lenin Square](https://novosibirsk.gid360.ru/panorama/centr/pllenina) is open in the browser. The site shows November 1, 2023 and the mark “aerial photography.” The `gid360-square.png` frame retains the entire 1280×720 viewport, branding and site signature. The canvas occupies x=0–959, y=0–719, the top 59 pixels are covered by the header. The initial display mode is “small planet”. The position, height, direction, tilt and field of view of the camera are unknown. The frame confirms the visual accessibility of the tour, and a ground-level perspective is required to compare the horizon and perspective of the game view from ground level.

Top NSK channel publishes a ground [360-degree tour of the area](https://www.youtube.com/watch?v=bTciLiAZV5o). When moving to the 1:00 mark, the page loading in Chrome exceeded 16 seconds, the frame from the video was not confirmed. When trying again, an HTTP 200 was received, but the player remained at 0:00 with a play button and no frame. The temporary browser is closed.

## Street-level reference photographs

The original miniature from [Lenin Square card](https://yandex.com/maps/65/novosibirsk/geo/ploshchad_lenina/1520636880/panorama/) was loaded via a Russian GET relay with the original order of parameters. The original is saved locally as `yandex-square-preview.jpg`, 500 × 240 pixels, without changing the frame. The photo shows the back of the Lenin figure, three figures of the sculptural group on the right, the edge of the granite pedestal and the buildings across the avenue. Theater outside the frame. The adjacent file `yandex-square-pose.json` contains the source and parameters. Survey point 55.030140, 82.921537, ground panorama (`isAir=false`), ID `1568388058_680808663_23_1584674100`. The original azimuth is −86.86141850685918°, the equivalent modulo 360° is 273.1385814931408°. The slope is listed as `tilt=1`, the sign relative to the game coordinate system requires verification. Camera height, roll, viewing angles and shooting date are not included in the thumbnail data.

The original miniature from [Opera House card](https://yandex.com/maps/org/novosibirskiy_gosudarstvenny_akademicheskiy_teatr_opery_i_baleta/1062011780/panorama/) shows the alley, decorations and statues without the theater façade. File `yandex-opera-preview-1.jpg`, 500 × 240. Regular point 55.029685, 82.921892, ID `1568390176_680813388_23_1782478571`, direction at address `243.664638,5.856862`.

For a ground view of the theater and monument in one frame, verified [photo by Obakeneko](https://commons.wikimedia.org/wiki/File:Lenin_Square_in_Novosibirsk.jpg), November 3, 2013, CC BY 3.0. There is a published 1280×960 copy stored in a local folder under the name `commons-obakeneko-2013.jpg`. The author set the shooting point to 55.029400, 82.919600. The monument is visible to the left of center, the dome and part of the main facade of the theater to the right. Camera height, azimuth, field of view and roll are unknown. The frame is suitable for checking the relative position of permanent objects. The appearance of the surface, signs, transport and vegetation dates back to 2013.

For comparison, install the game camera at the stated point of the desired frame. Select a direction based on the position of spaced objects, then check the height, inclination and viewing angle at several fixed points at different distances. A granite corner, contours of figures and distant buildings are suitable for Yandex miniatures. Lenin's pedestal, the top of the dome and the corners of the theater facade are suitable for the Commons photo. Record the selected values as game camera parameters. Compare images with the same width-to-height ratio, leaving full references in a local folder.

In interactive Yandex Maps, open the card thumbnail and rotate the open panorama to the theater if access to the interface is restored. If necessary, select an adjacent point on the blue coverage line. Save the stock link via the “Share” menu, write down the parameters from the link and save the full frame with the interface. [Yandex Maps Help](https://www.yandex.ru/support/maps/ru/concept/panoramas.html)

## Downtown reference views

The machine directory `local/screenshots/panorama/center-views.jsonl` contains 7 Yandex entries. Coordinates and direction taken from `currentPanorama` public cards; this is view metadata, not independent geodetic verification. The slope is preserved in the source notation. Camera height and field of view have not been established. The city hall card refers to Romanova Street, north of the square.

| Card | Latitude | Longitude | Direction, degrees | Status |
|---|---:|---:|---:|---|
| [Area](https://yandex.com/maps/65/novosibirsk/geo/ploshchad_lenina/1520636880/panorama/) | 55.030140 | 82.921537 | 273.138581 | Local miniature viewed: sculptural group and avenue |
| [Theater](https://yandex.com/maps/org/novosibirskiy_gosudarstvenny_akademicheskiy_teatr_opery_i_baleta/1062011780/panorama/) | 55.029685 | 82.921892 | 243.664638 | Local miniature viewed: decorative alley, façade not visible; authenticity as street footage has not been established |
| [Lenin House](https://yandex.com/maps/org/dom_lenina/71319509462/panorama/) | 55.028115 | 82.923043 | 257.0 | Card and metadata; image not verified |
| [Trade building](https://yandex.com/maps/org/gorodskoy_torgovy_korpus/140394678393/panorama/) | 55.028979 | 82.920594 | 258.9 | Card and metadata; image not verified |
| [Monument](https://yandex.com/maps/org/v_i_lenin/98880879245/panorama/) | 55.030138 | 82.920974 | 95.7 | Card and metadata; image not verified |
| [City Hall, Romanova Street](https://yandex.com/maps/org/meriya_goroda_novosibirska_departament_investitsiy_potrebitelskogo_rynka_innovatsiy_i_predprinimatelstva/225774738307/panorama/) | 55.035029 | 82.919343 | 88.1 | Card and metadata; image not verified |
| [Lenin Street, 3](https://yandex.com/maps/org/road/154349701989/panorama/) | 55.029718 | 82.917036 | 174.8 | Card and metadata; image not verified |

Previously, 2 original thumbnails of 500 × 240 pixels were saved, 44,495 bytes in total; SHA-256 are written in the directory. They were not recoded. Their independent long-term storage requires a separate verification of rights. [Clause 5.1.6 of the Yandex Maps API terms](https://yandex.ru/legal/maps_api/ru/) limits the storage of service data to temporary caching for the specified purposes. Display of panoramas is limited by the standard player or SDK. No additional images were saved to the offline archive. To view, use links to cards and the standard interface.

For Google, two requested points on Krasny Prospekt returned a message about the absence of Street View; no confirmed species added. [Google Maps Platform Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) specifically provide for the ability to cache the panorama ID, subject to compliance with the documentation; this is not permission to create a stand-alone image archive. For new points, first get a working link in the standard viewer and check the image.


## Verification in an existing Chrome session

In the existing Yandex Maps tab, two mouse turns are performed, a transition along the white arrow and transitions along the coverage on the bottom map. Parameters before and after actions are read in the address bar via Windows UI Automation. Completion is confirmed by changing the direction or shooting point in the URL and changing the image. To go to a separate point, the change of identifier is also confirmed. When switching to other tabs, the actions were paused until the Yandex Maps tab was selected again.

Six verified WebP frames with Yandex attribution are saved in a local folder. The full window view has a size of 1920 × 1139. The panorama rectangle in full frame coordinates is x=0, y=131, width 1920 and height 710. Copies with the selected rectangle retain the Yandex signature. The user's original snapshot is stored separately as `live-user-provided.png`. Metadata of six frames and action are recorded in `live-yandex-poses.json`.

| File | Camera position | In the frame |
| --- | --- | --- |
| `live-01-original.webp` | 55.030255, 82.921675. Direction 104.049143°, tilt 5.961505° at URL. ID `1568388880_680807472_23_1658057898`. | Theatre, flower garden and square in summer, the interface shows 2022. |
| `live-02-east-turn.webp` | Same point and ID. Direction 140.118733°, inclination 0.237167°. | Turn to the southern part of the square, the theater is on the left. |
| `live-03-forward.webp` | 55.030248, 82.921739. Direction 140.637140°, inclination 0.237167°. ID saved. | The nearest step along the white arrow, the position of the foreground has changed. |
| `live-04-avenue.webp` | 55.030163, 82.921608. Direction 140.637140°, inclination 0.237167°. There is no ID in the URL. | Winter perspective of the theater square, in the interface the year is 2025. |
| `live-05-winter-theatre.webp` | The same winter point. Direction 96.240868°, inclination 0.237167°. There is no ID in the URL. | The facade of the theater behind the New Year tree, the year 2025 in the interface. |
| `live-07-north-edge.webp` | 55.030301, 82.923178. Direction 163.083256°, inclination 0°. ID `1568391677_680816525_23_1658058806`. | Square and street, 2022 in the interface. Part of the image loaded with reduced detail. |

The series URL reports `panorama[span]=114.691726,60.000000`. The height of the camera, the roll and the exact calendar date of the shooting are unknown. To compare the summer play frame with the facade of the theater, the user's original perspective was taken, which was confirmed by a repeated shot of the open window.


## Verification in an isolated session

The `tools/lab/isolated-panorama.cjs` runs a separate headless Chrome with a temporary Playwright profile. It does not connect to the user's browser and does not control the operating system cursor. Examples of launching from the project root:

```powershell
node tools/lab/isolated-panorama.cjs --frame 1
node tools/lab/isolated-panorama.cjs --url 'https://yandex.ru/maps/65/novosibirsk/?...'
node tools/lab/isolated-panorama.cjs --frame 1 --drag 800,360,600,360 --save-image
```

`--frame` selects one entry in order from `live-yandex-poses.json`; `--url` accepts an explicit link to Yandex Maps or Google Maps. `--drag` specifies coordinates within a 1280×720 viewport and is only executed in the Playwright page. Optionally, `PANORAMA_CHROME` points to the Chrome executable. `PANORAMA_PROXY` only allows owner-authorized proxy addresses without embedded credentials; the tool does not output it. System network settings are not changed.

By default, only the result and URL parameters are recorded. The `--save-image` saves the full viewport as JPEG at 82 quality, without cropping, provided saving is enabled for the specific source. Lossy JPEG can smooth out details; field of view and interface position need to be checked separately. The image and log are located in the local folder `local/screenshots/panorama/isolated/`, its budget is 15 MiB. Restrictions on the rights to offline storage of Yandex and Google materials are described above. Status `unverified` requires frame review and attribution: the HTML itself and URL parameters do not validate the image. At 429, execution terminates without further requests.

Tested syntax and handling of launch without arguments. Due to memory limitations, the browser did not launch during this check; working with panorama and isolation during startup still require a separate check in the allowed window.
