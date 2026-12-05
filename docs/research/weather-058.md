# Time of day and weather

The shared WebGL client uses a continuous local Novosibirsk clock with a representative 15 July sky. The default clock begins at 12:00 and completes a day in 36 minutes of gameplay. The astronomical convention is east +X, up +Y, north −Z, with UTC+7 local civil time. Solar declination and equation of time use the NOAA fractional-year approximation. The sky and sun do not consume live weather or astronomy services. A stopped game holds the clock. [NOAA solar position equations](https://www.gml.noaa.gov/grad/solcalc/solareqns.PDF)

The sky uses altitude-controlled colour ramps, a directional solar disc and twilight scattering lobes. Horizon and zenith colours, aerial haze and hemisphere exposure share the solar phase. Cloud shapes come from a periodic 256² R8 field. The visible cloud sheet projects onto the same world map that modulates direct solar light on outdoor Lambert and Standard surfaces. Only part of the cloud layer transmittance is lost at its densest points, preserving diffuse sky illumination. The scattering lobes and flat cloud sheet are approximations suitable for this WebGL version. Cloud geometry does not surround or intersect a pilot flying through the sheet. [Hillaire atmosphere technique](https://doi.org/10.1111/cgf.14050) · [Guerrilla cloud research](https://www.guerrilla-games.com/read/the-real-time-volumetric-cloudscapes-of-horizon-zero-dawn)

Street luminaires derive their positions from the modeled lenses. Vehicle headlamp pairs remain visible at a distance using a single bounded draw. A small group of nearest spotlights projects the pools on streets and objects. Selection favours the occupied vehicle and adds distance hysteresis. A shadow-capable lamp or headlamp casts from its local source via a cached PCF spot map. Window glow uses the same existing glazing apertures and frame geometry or the same source mask as the generic facade texture. Glows are artistic, so the window occupancy and positions of active real-world lights are unspecified. [Three.js r180 shadow pass](https://raw.githubusercontent.com/mrdoob/three.js/r180/src/renderers/webgl/WebGLShadowMap.js) · [Karis finite-radius light falloff](https://de45xmedrsdbp.cloudfront.net/Resources/files/2013SiggraphPresentationsNotes-26915738.pdf)

| Setting | Directional map | Directional refresh ceiling | Spot maps | Spot refresh ceiling | Spot sources | Rain strokes | Dust/exhaust wisps |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Low | 768² | 4 Hz | 0 | 0 | 2 | 250 | 80 |
| Medium | 1,024² | 8 Hz | 1 × 512² | 6 Hz | 3 | 600 | 160 |
| High | 1,536² | 12 Hz | 2 × 512² | 8 Hz | 4 | 1,000 | 240 |

The physical render target footprint for high maps is roughly 22 MiB at 8 bytes per pixel including colour and depth storage, before driver alignment. The 256² cloud field uses about 85 KiB with mip levels. These are allocation estimates. The renderer's existing frame profile records actual submitted draws and triangles. Environment diagnostics expose live spot counts, refresh counts, particle counts, sun altitude/azimuth, cloud density and the active tier.

Rain strokes animate in a camera-local volume. The pool of dust and exhaust advances from presented vehicle poses. Dry dust uses nearby surface material and wheel slip and falls off as rain strengthens. Nearby light cones tint the particles. Central asphalt darkens during rain. Weather does not modify physics coefficients. Metro scenes suppress sky and precipitation and retain the existing independent background. [NVIDIA rain rendering](https://developer.download.nvidia.com/SDK/10/direct3d/Source/rain/doc/RainSDKWhitePaper.pdf)

## Integration and verification

`createSquare().environment` exposes `get()`, `set(patch, { immediate })` and `stats()`. Portable saves should store time, weather and clock state. Graphics quality is a device preference. The survey-only browser hook `window.nskSetSurveyEnvironment` applies a preset and optionally draws fixed timesteps for temporal checks.

Run the environment unit tests through `npm test`. Run `tools/lab/weather-browser.cjs` with a regular Vite server and the existing Playwright package. The script captures named day, dawn, dusk, night, rain and fog images and checks moving shadow refreshes and the metro boundary. The game screenshots and JSON are written under the ignored `local/screenshots/058-weather` directory. Run a matched profile against the same camera and target integrated GPU to accept performance. Results from a software backend establish WebGL compatibility and fixture behaviour.
