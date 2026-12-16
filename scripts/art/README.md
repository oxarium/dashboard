# Page art and paper

Two kinds of raster sit under the console, both rebuilt from this folder (Python 3 with numpy,
Pillow and scipy):

```sh
python3 paper.py ../../static/paper            # the paper tiles (our own noise and fibres)
python3 fetch.py /tmp/art-src                   # the five lithographs, licence checked on download
python3 photoart.py /tmp/art-src ../../static/art
```

## Paper (`static/paper/`)

`paper-light.webp` and `paper-dark.webp` are drawn from noise in `paper.py` (mottle, tooth and
fibres on a torus, so the tile repeats without a seam). Our own work; no source image.
The light tile is multiplied over the paper colour, the dark one screened over the night paper.

## Page art (`static/art/`)

Each scene is a plate from Franz Wilhelm Junghuhn's Java album (lithographs by C. W. Mieling,
1853–1854) or his 1852 travel account, cropped, re-toned to one terracotta ink and printed as a
halftone by `photoart.py`. All five are public domain (the artists died in the nineteenth century;
the Rijksmuseum scans are dedicated CC0).

| Scene    | Used for                                   | Source                                                                                                                                                                                                                 | Licence       |
| -------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| temple   | workspace, account                         | [Gezicht op een landschap op het Diengplateau, RP-P-2018-1020](https://commons.wikimedia.org/wiki/File:Gezicht_op_een_landschap_op_het_Diengplateau,_RP-P-2018-1020.jpg), Rijksmuseum (mirrored)                       | CC0           |
| terraces | a project's pages                          | [North Shore near Samarang, KITLV 50G1](<https://commons.wikimedia.org/wiki/File:KITLV_-_50G1_-_Junghuhn,_Franz_Wilhelm_(1809-1864)_-_Mieling,_C.W._-_North_Shore_near_Samarang_-_Colour_lithography_-_1853-1854.tif>) | Public domain |
| lake     | analytics                                  | [Gezicht op de Patenggang meer, RP-P-2018-1023](https://commons.wikimedia.org/wiki/File:Gezicht_op_de_Patenggang_meer,_RP-P-2018-1023.jpg), Rijksmuseum                                                                | CC0           |
| harbour  | billing, plan, usage, ledgers, admin money | [Rückreise: Tapanuli-Bai (1852)](https://commons.wikimedia.org/wiki/File:Junghuhn_Rueckreise_Tapanuli-Bai.jpg)                                                                                                         | Public domain |
| volcano  | servers, admin                             | [Mount Merapi, KITLV 50H8](<https://commons.wikimedia.org/wiki/File:KITLV_-_50H8_-_Junghuhn,_Franz_Wilhelm_(1809-1864)_-_Mieling,_C.W._-_Mount_Merapi_(Gunung_Merapi)_-_Colour_lithography_-_1853-1854.tif>)           | Public domain |

Each scene ships at 1600 and 800 px wide, each printed at its own size so the dots stay round.
