# Put checks on a striped gate

[Open Signals in Classic Studio](../../examples/studio/index.html?sample=signals)

The gate has two colours, **Ink** and **Gold**. A mask picks where each colour shows. You can replace the mask while keeping the stripes in the reflections.

![The door starts with diagonal bands. Paint mixes Ink and Gold using Stripes.](../../examples/docs/pictures/edit-graph-before.jpg)

1. Check that **Door** is selected under **Checkpoint**. Find **Shader graph** in the properties. On a narrow screen open **Inspect**.
2. Below **Finish**, choose **Checker** in the list beside **＋ Add node**. Press **＋ Add node**. The new node is called **checker1**. The door still has stripes because nothing reads the new pattern yet.
3. Under **Paint**, set **Mask** to **checker1**. Leave **Finish** connected to **Stripes**. The preview shows checks.
4. Press **Apply graph**. Wait for **Applied shader graph**. **Undo** returns to stripes and **Redo** restores the checks.
5. Choose **Export preset** to keep the material as `Door.material.json`. To take the whole gate with you, use the scene’s **Export**.

![The same door with dark and yellow checks. Paint reads checker1 and Finish still reads Stripes.](../../examples/docs/pictures/edit-graph.jpg)

## What changes under the light

**Paint** multiplies the base colour and any colour map. A dark base can hide the checks. **Finish** inverts the band pattern and multiplies the surface roughness. Follow the **Color** and **Roughness** outputs at the bottom to see which nodes affect each.

The graph can contain up to 24 nodes. Every connected pattern adds work when the material is drawn. This graph uses six nodes. Try it on the intended phone before covering a large wall. The editor checks connections and compiles a proposed graph before accepting it. An input that leads back to itself makes a cycle. Break the loop before applying.

For a single repeating pattern the [box exercise](edit-a-scene.md) needs no graph.
