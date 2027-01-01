# Swapping outfits

Each row links to eight colour views. In the same source folder, body-normal.png supplies surface directions and top.png looks straight down, nose toward the lower edge. Use the base head and hands for both changes of clothes.

| Base | First outfit | Second outfit |
| --- | --- | --- |
| [Man](base-man/source/body.png) | [Work denim](man-denim/source/body.png) | [Cable knit](man-knit/source/body.png) |
| [Woman](base-woman/source/body.png) | [Rainwear](woman-rain/source/body.png) | [Cardigan](woman-cardigan/source/body.png) |

## Cut rows

Match the shirt hem to the waist, the cuff to the hand and the bottom of the trousers to the shoe. These are maximum absolute differences from the corresponding base cell, measured in original pixels without rescaling. Front heights are 412 and 405 px.

| Outfit | Shoulder | Wrist | Waist | Ankle | Worst / height |
| --- | ---: | ---: | ---: | ---: | ---: |
| Denim | 1 | 1 | 1 | 4 | 0.97% |
| Knit | 1 | 1 | 1 | 2 | 0.49% |
| Rain | 2 | 1 | 1 | 2 | 0.49% |
| Cardigan | 1 | 1 | 3 | 4 | 0.99% |

Measurements use the 443 px cells from the train 125 drawings.py figures function. On each side sample the upper outline 52 px from centre and the middle of the hand 22 px from the fingertip. Take the median of both sides. In the two profiles the hand hides the shoulder and cuff, so I checked these visually. For the waist and ankle in all eight views, find the strongest summed RGB change between successive rows inside the outline in rows 175–203 and 391–408. These are seam estimates. Check the first cuts on the carved mesh, especially the wide hems on the flats.

## From above

Centre on the fingertip midpoint and scale the overhead span to the front. The man spans 383 px in front and 1,616–1,619 above. The woman spans 360–361 px in front and 1,635–1,637 above. Estimated distances from the middle in front pixels, front / overhead, rounded to the nearest pixel for each family of three drawings.

| Family | Ear | Shoulder | Elbow | Fingertip |
| --- | ---: | ---: | ---: | ---: |
| Man | 22 / 22 | 42 / 40 | 94 / 96 | 192 / 192 |
| Woman | 22 / 25 | 38 / 37 | 88 / 90 | 180 / 180 |

The elbow is estimated halfway from the shoulder to the cuff under the sleeve. The offsets are below 2% of the full span. The folder checker found zero errors in the six sets. Its one caution is the back of the man's neck on the separate head sheet, about 4% shorter. Leave overlap at the collar.
