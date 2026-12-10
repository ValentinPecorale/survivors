# ASCII cursor reveal (service page models)

From the supplied `ascii-reveal.zip` export: the model stays chrome, and a soft circle round the cursor redraws it in
ASCII. `settings.ts` holds the export's values (only the cursor mode's; its unused random mode is left out) as the defaults of
the panel's Services tab.

`ascii-atlas.js`, `distance-transform.js` and `text-fonts.js` are the export's copies of helpers from
@basementstudio/shader-lab 3.1.0 (author: Tobi Moccagatta / basement.studio), unchanged.

Changes from the export, in `shaders.ts` and `pass.ts`:

- The output is transparent (premultiplied) outside the model, so the page's dot grid shows round it. Inside the
  model's outline, the ASCII sits on the page's black.
- The chrome is drawn to the canvas as without the effect, and only the ASCII is laid over it. (Passing it through a
  target first resolved its highlights before tone mapping, which made them harsher.) The model is drawn twice while
  the circle is up.
- The glyphs keep the size they have on the export's full-screen canvas (window width / `columns`), not 280 columns
  squeezed into a small plate.
- The random-reveal and `revealChrome` branches are removed.
