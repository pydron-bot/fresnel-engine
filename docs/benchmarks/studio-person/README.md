# A moving portrait

[Compare four adults on the same rig](cast/README.md) · [Reproduce the fitting](../../roadmap/studio-people.md)

[Refined portrait](refinement/README.md) · [Full body in motion](body/fit/README.md) · [Plan for more people](../../roadmap/studio-people.md)

The original portrait trial follows.

Run `npm run dev` and open `studio-person/index.html` under the Vite base. Add `?webgl` for WebGL 2. Switch **High** to **Phone**, choose a view, try **Smile**, then **Animate**. The portraits use an 85 mm lens on a square 24 mm gate at 1.3 m against #f2eae0. For the waist view the same lens steps back to 2.38 m.

I started with [two views of one fictional 31-year-old](study.jpg), generated from text for this study. I traced the silhouette, depths and face landmarks into cross sections. The surface samples both views, blending around the temples. Lids close over curved eye patches. Separate lip edges reveal recessed teeth as the cheeks lift. I swept unequal elliptical locks along hand-placed curves from an offset part, tucked one side back and drew the finer strands separately. The collar hides the transition from moving neck to stationary shoulders. Phone uses the same curves with fewer samples.

**Another character** would take roughly two to three working days for new views, retracing, hair, expression fitting and checks on both tiers. That estimate assumes a similar top and range of motion. To expose cheek width in Studio, store one normalized value with the character, ease its influence from eye socket to jaw and rebuild the same sections on both tiers. Hold eyelid and lip seams together and reuse the same texture coordinates. Preview the smile and side view before saving.

**Limits.** The face texture carries some illumination. Relighting it from the side would expose that. The iris slides across a curved surface, so its edge looks thin in profile. The cut ends of the hair can still look pointed. It turns rigidly with the head. This is a clothed bust with a small set of expressions. It has no speech shapes, full-body skeleton or hair simulation.

Run `ROADMAP_SHOTS=/tmp/portrait node scripts/studio-person.mjs` to reproduce the 720 × 720 captures and check pixels, movement, backend and geometry budgets. Add `--preview` after `npm run build:site` for production.

## Production captures

Chromium with SwiftShader rendered 24,089 triangles on Phone and 109,341 on High in seven draws each, including the output pass. Both backends gave those counts. These are geometry measurements. A physical phone has yet to be tested.

| Pose | High | Phone |
| --- | --- | --- |
| Front · WebGPU | ![Front high](gpu-high-front.png) | ![Front phone](gpu-phone-front.png) |
| Smile · WebGPU | ![Smile high](gpu-high-front-smile.png) | ![Smile phone](gpu-phone-front-smile.png) |
| Three-quarter · WebGPU | ![Three-quarter high](gpu-high-three.png) | ![Three-quarter phone](gpu-phone-three.png) |
| Three-quarter smile · WebGPU | ![Three-quarter smile high](gpu-high-three-smile.png) | ![Three-quarter smile phone](gpu-phone-three-smile.png) |
| Profile · WebGPU | ![Profile high](gpu-high-profile.png) | ![Profile phone](gpu-phone-profile.png) |
| Profile smile · WebGPU | ![Profile smile high](gpu-high-profile-smile.png) | ![Profile smile phone](gpu-phone-profile-smile.png) |
| Waist · WebGPU | ![Waist high](gpu-high-waist.png) | ![Waist phone](gpu-phone-waist.png) |
| Three-quarter · WebGL 2 | ![Three-quarter high](gl-high-three.png) | ![Three-quarter phone](gl-phone-three.png) |
| Gaze · WebGL 2 | ![Gaze high](gl-high-look.png) | ![Gaze phone](gl-phone-look.png) |
| Blink · WebGL 2 | ![Blink high](gl-high-blink.png) | ![Blink phone](gl-phone-blink.png) |
| Smiling blink · WebGL 2 | ![Smiling blink high](gl-high-smiling-blink.png) | ![Smiling blink phone](gl-phone-smiling-blink.png) |
| Turning · WebGL 2 | ![Turning high](gl-high-turned-waist.png) | ![Turning phone](gl-phone-turned-waist.png) |

## Study source

OpenAI ImageGen, 2026-12-29 UTC. The [Terms of Use, Content](https://openai.com/policies/terms-of-use/) and [Services Agreement §4](https://openai.com/policies/services-agreement/) assign OpenAI's rights in the output to the user or customer to the extent the law permits. On that basis the project can distribute its original results under MIT to the extent it owns those rights. This does not guarantee copyright, exclusivity or clearance of third-party rights. The sheet is AI-generated, from the text below alone. No real person's likeness was requested.

> Create an original digital character artist's reference sheet for modeling a 3D video game character, entirely imaginary adult woman aged 31, no resemblance to any real person. Landscape 3:2 image. Precisely TWO side-by-side aligned closeup portraits showing exactly the same person, LEFT an EXACTLY FRONTAL view looking straight at the camera with a level head, RIGHT an EXACTLY SIDE PROFILE view looking LEFT. Zero tilt, no perspective distortion, orthographic lens, same scale with eye heights matching. Portraits tightly cropped to the tops of the heads, neck and the top edge of a plain dark pine green high crewneck T-shirt. Plain warm pale grey studio background. Natural, realistic and very appealing. Woman with peach olive skin, small irregular freckles on her cheeks and across her nose, soft round cheekbones, a beautiful softly tapered oval heart-shaped face with a neat rounded chin, kind expressive olive hazel eyes, shaped medium-thick dark brown brows, fine dark eyelashes and a lightly upturned nose. Well-proportioned subtle muted rose lips CLOSED gently touching, relaxed neutral face. A hint of cheek blush, matte, natural subtle pores, no noticeable makeup. Rich chestnut brown hair swept away from the face, pulled back behind the crown, tucked behind both ears so you see both ears, full forehead jaw and hairline with scattered baby hairs exposed, NO loose strands in front of any skin. Flat bright even diffuse front studio light like a diffuse albedo reference, no harsh shadows, no dramatic highlights, pin-sharp details. No jewelry, no text, no labels, no dividing line. This is a fictional synthetic character.
