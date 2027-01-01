# Swapping outfits

Each row links to eight colour views. In the same source folder, body-normal.png supplies surface directions and top.png looks straight down, nose toward the lower edge. Use the base head and hands for both changes of clothes.

| Base | First outfit | Second outfit |
| --- | --- | --- |
| [Man](base-man/source/body.png) | [Work denim](man-denim/source/body.png) | [Cable knit](man-knit/source/body.png) |
| [Woman](base-woman/source/body.png) | [Rainwear](woman-rain/source/body.png) | [Cardigan](woman-cardigan/source/body.png) |

## Cut rows

Match the shirt hem to the waist, the cuff to the hand and the bottom of the trousers to the shoe. These are maximum absolute differences from the corresponding base cell, measured in original pixels without rescaling. Front heights are 413 and 405 px.

| Outfit | Shoulder | Wrist | Waist | Ankle | Worst / height |
| --- | ---: | ---: | ---: | ---: | ---: |
| Denim | 1 | 1 | 1 | 4 | 0.97% |
| Knit | 0 | 1 | 1 | 3 | 0.73% |
| Rain | 2 | 1 | 1 | 2 | 0.49% |
| Cardigan | 1 | 1 | 3 | 4 | 0.99% |

Measurements use the 443 px cells from the train 125 drawings.py figures function. On each side sample the upper outline 52 px from centre and the middle of the hand 22 px from the fingertip. Take the median of both sides. In the two profiles the hand hides the shoulder and cuff, so I checked these visually. For the waist and ankle in all eight views, find the strongest summed RGB change between successive rows inside the outline in rows 175–203 and 391–408. One ambiguous measurement needs both legs separately. At back left on knit the strongest contrast changes legs, reading 401 vs 406. Split at the centre and the left half reads 404 vs 406 and the right half 401 vs 401. The table uses these corresponding legs. These are seam estimates. Check the first cuts on the carved mesh, especially the wide hems on the flats.

## From above

Centre on the fingertip midpoint and scale the overhead span to the front. The man spans 383–384 px in front and 1,616–1,619 above. The woman spans 360–361 px in front and 1,635–1,637 above. Estimated distances from the middle in front pixels, front / overhead, rounded to the nearest pixel for each family of three drawings.

| Family | Ear | Shoulder | Elbow | Fingertip |
| --- | ---: | ---: | ---: | ---: |
| Man | 22 / 22 | 42 / 40 | 94 / 96 | 192 / 192 |
| Woman | 22 / 25 | 38 / 37 | 88 / 90 | 180 / 180 |

The elbow is estimated halfway from the shoulder to the cuff under the sleeve. The offsets are below 2% of the full span. The folder checker found zero errors in the six sets. Its one caution is the back of the man's neck on the separate head sheet, about 4% shorter. Leave overlap at the collar.

## Measured rows by view

Rows start at zero in each cell. Columns after the outfit give shoulder, wrist, waist and ankle. Read each group from front through front left, left, back left, back, back right, right and front right. A −1 marks an occluded landmark. These are the raw values before separating the two legs as described above.

```text
base-man 82,86,-1,85,82,85,-1,86 99,100,-1,100,99,99,-1,99 193,193,193,193,194,194,195,194 400,402,404,401,405,406,405,401
man-knit 82,86,-1,85,82,85,-1,86 99,100,-1,100,99,100,-1,100 194,194,194,194,195,195,195,195 400,401,406,406,408,405,408,404
man-denim 82,86,-1,84,83,85,-1,87 99,100,-1,99,100,99,-1,100 194,194,193,194,195,195,195,195 402,403,407,405,407,408,408,405
base-woman 87,88,-1,90,88,90,-1,90 101,101,-1,102,102,104,-1,103 185,185,184,183,184,184,184,187 398,400,405,401,401,402,402,400
woman-rain 85,87,-1,89,88,90,-1,90 100,100,-1,102,102,104,-1,103 184,184,183,184,184,184,184,186 399,399,405,401,400,402,402,402
woman-cardigan 87,88,-1,90,89,90,-1,90 100,100,-1,102,102,103,-1,102 186,185,185,184,185,186,187,187 402,403,403,403,404,405,406,404
```
