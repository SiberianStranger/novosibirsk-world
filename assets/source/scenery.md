# Scenery asset provenance

The six runtime files are in `apps/web/public/scenery/`. Source licenses checked
on 2026-11-28. Each listed input is available under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Poly Haven's
license applies to the asset files. The OpenGameArt project page identifies
the branch PNGs as photographs made by the uploader.

## Runtime files

| File | Pixels | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `asphalt.jpg` | 512 × 512 | 25,036 | `6988e033f395c85f6b439cd33a30ec1421250af2437f63c962f52d2d8859c015` |
| `grass.jpg` | 512 × 512 | 54,735 | `fd3c82d9a48b99fcae80eaa66994b09fd34b7cd2731c179b7bbd7be7fda386ed` |
| `paving.jpg` | 512 × 512 | 58,538 | `1442733ce76ceda30e0e287ce6e09532f3311e66386068aa136c5f49884cdcc6` |
| `sky.jpg` | 2048 × 1024 | 139,704 | `228efecb603e30d29cf0621c1e7aaa5791bb33a025503476533260278629fe74` |
| `tree-1.png` | 512 × 512 | 241,852 | `624042f20ebd1891ef81643ec7fc328a71556e92becbcb5ca984e9fa5456f7b4` |
| `tree-2.png` | 512 × 512 | 306,387 | `1eda3ef91d662c4ba6748310a5036473135fed9d676bdeb6057480c119da21a3` |


The plaza now uses an original 512-square patterned concrete atlas. Each full motif uses four tiles whose stamped quarter arcs meet at one corner. Some joints and slabs have small chips, grit and hairline cracks. tools/assets/plaza_stone.py reproduces the layout without copying panorama pixels. The original P1 square-stone material is preserved in the earlier Windows package.

## Individual inputs

| Input | Credit | Source download | SHA-256 |
| --- | --- | --- | --- |
| [Clean Asphalt](https://polyhaven.com/a/clean_asphalt) | Dimitrios Savva | [Original](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/clean_asphalt/clean_asphalt_diff_1k.jpg) | `ddf9224e9cfa3eb2998d9097e4cd34bd3630c85e0e6798e5a0a000415a684083` |
| [Grass Ground](https://polyhaven.com/a/grass_ground) | Charlotte Baglioni | [Original](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/grass_ground/grass_ground_diff_1k.jpg) | `a79cc5ed65af0f80261b39a383b64a8c5272c5144d724deb43dbc29f0e4cd19b` |
| [Pavement 04](https://polyhaven.com/a/pavement_04) | Jan Burghardt | [Original](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/pavement_04/pavement_04_diff_1k.jpg) | `b523617cd1add687f12caac776c29ef7bf943fa1b70bcc1adaab20e4277ca0da` |
| [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal, sky edit by Jarod Guest | [Original](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloofendal_48d_partly_cloudy_puresky_2k.hdr) | `5244534e9cf5b606f2ff513aa00ddb161b0a4826ffd88a0d3bd03ac29247d198` |
| [Bark Willow 02](https://polyhaven.com/a/bark_willow_02) | Charlotte Baglioni | [Original](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_willow_02/bark_willow_02_diff_1k.jpg) | `95e1380566834aab220bd8ea9a5287f3bfff46910c18017fcb46ebbbe832024f` |
| [vegetation_tree_branch_10.png](https://opengameart.org/content/paramecijs-vegetation-base-texture-pack) | paramecij (para) | [Original](https://opengameart.org/sites/default/files/vegetation_tree_branch_10.png) | `e47cb1d1c58354acdd4f89e5736cd450d3f84e1dcf56c6711de16cf62b197134` |
| [vegetation_tree_branch_17.png](https://opengameart.org/content/paramecijs-vegetation-base-texture-pack) | paramecij (para) | [Original](https://opengameart.org/sites/default/files/vegetation_tree_branch_17.png) | `b5362a6dda527a6e674e8532bcf1b24da76dbdbd3027bb0738bd90feb9a3a1f7` |
| [vegetation_tree_branch_30.png](https://opengameart.org/content/paramecijs-vegetation-base-texture-pack) | paramecij (para) | [Original](https://opengameart.org/sites/default/files/vegetation_tree_branch_30.png) | `b1ea33293aa6194c1dd81acf26f440e50a59b5844ce0cb466d26bad76dd2247d` |


## Runtime preparation

- Asphalt, worn grass and paving use the diffuse photos as sRGB base color.
  Reduced from 1024 to 512 pixels with Lanczos sampling and encoded at JPEG
  quality 83 with full chroma resolution. Asphalt received mild neutral
  brightening, grass received a green color balance and paving received mild
  desaturation and brightening. The source tiles measure approximately 2.1 m,
  2.51 m and 3.1 m respectively. The initial pack ships base color maps only.
- Both tree variants are composites of photographed leafy branches arranged
  over a tapered, photograph-textured trunk and boughs. The PNGs retain
  transparency around individual leaves and between the branches. The trunk
  anchors at the lower center. The second variant has a narrower crown.
- The 2:1 sky is the original 2048 × 1024 RGBE panorama converted to sRGB JPEG
  at quality 85. Linear RGB received an exposure multiplier of 1.25 and
  luminance-based highlight compression before the sRGB transfer function.
  The upper hemisphere contains the recorded daylight clouds. The lower
  hemisphere is the sky-only edition's blurred fill, normally hidden by the
  ground. Use the JPG for the visible background.

[Poly Haven license policy](https://polyhaven.com/license).

## Novosibirsk brick study

nsk-brick.webp (512 × 512, 61 574 bytes, SHA-256 516a6ff86a43163135f5a0a87b0a81b834a2624644afd4b8f4ae4ee6c551307b) derives from [Brick house, Novosibirsk](https://commons.wikimedia.org/wiki/File:Brick_house,_Novosibirsk.jpg), К.Артём.1, 2015, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The same license applies to this adaptation. A cropped sample from the source was redrawn with ImageGen to correct perspective, downsampled and mirrored into a repeating tile. It supplies a generic masonry plinth, not evidence of the material at a particular address. The underlying source and visual checks are retained locally.
