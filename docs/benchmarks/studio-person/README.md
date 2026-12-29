# A moving portrait

Run `npm run dev` and open `studio-person/index.html` under the Vite base. Add `?webgl` for WebGL 2. Switch **High** to **Phone**, choose a view, try **Smile**, then **Animate**. The portraits use an 85 mm lens on a square 24 mm gate at 1.3 m against #f2eae0. For the waist view the same lens steps back to 2.38 m.

I started with [two views of one fictional 31-year-old](../../../examples/studio-person/study.png), generated from text for this study. I traced the silhouette, depths and face landmarks into cross sections. The surface samples both views, blending around the temples. Lids close over curved eye patches. Separate lip edges reveal recessed teeth as the cheeks lift. I swept unequal elliptical locks along hand-placed curves from an offset part, tucked one side back and drew the finer strands separately. The collar hides the transition from moving neck to stationary shoulders. Phone uses the same curves with fewer samples.

**Another character** would take roughly two to three working days for new views, retracing, hair, expression fitting and checks on both tiers. That estimate assumes a similar top and range of motion. To expose cheek width in Studio, store one normalized value with the character, ease its influence from eye socket to jaw and rebuild the same sections on both tiers. Hold eyelid and lip seams together and reuse the same texture coordinates. Preview the smile and side view before saving.

**Limits.** The face texture carries some illumination. Relighting it from the side would expose that. The iris slides across a curved surface, so its edge looks thin in profile. The cut ends of the hair can still look pointed. It turns rigidly with the head. This is a clothed bust with a small set of expressions. It has no speech shapes, full-body skeleton or hair simulation.

Run `ROADMAP_SHOTS=/tmp/portrait node scripts/studio-person.mjs` to reproduce the 720 × 720 captures and check pixels, movement, backend and geometry budgets. Add `--preview` after `npm run build:site` for production.
