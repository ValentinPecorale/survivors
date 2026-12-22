import { config, fields, singleton } from '@keystatic/core'

const intro = (label: string, path: `src/content/sections/${string}`, extra: Record<string, ReturnType<typeof fields.text> | ReturnType<typeof fields.array>> = {}) => singleton({
  label,
  path,
  format: { data: 'json' },
  schema: {
    heading: fields.text({ label: 'Heading', validation: { isRequired: true } }),
    text: fields.text({ label: 'Text', multiline: true, validation: { isRequired: true }, description: 'The text flows into two columns on desktop and one column on mobile.' }),
    ...extra,
  },
})

export default config({
  storage: { kind: 'local' },
  singletons: {
    about: intro('About — opening frame + words', 'src/content/sections/about', {
      whatLabel: fields.text({ label: 'Second frame · label', validation: { isRequired: true } }),
      whatText: fields.text({ label: 'Second frame · text', multiline: true, validation: { isRequired: true } }),
      words: fields.array(fields.text({ label: 'Word', validation: { isRequired: true } }), {
        label: 'Highlight words',
        description: 'Typed one at a time in the pinned second frame: scrolling deletes the current word letter by letter, then types the next. The gradient hugs the text. The last word, fully typed, ends the section.',
        itemLabel: props => props.value,
      }),
      projects: fields.array(fields.object({
        title: fields.text({ label: 'Name', validation: { isRequired: true } }),
        tag: fields.text({ label: 'Services', description: 'e.g. Branding, Website, AI Development.' }),
        description: fields.text({ label: 'Description', multiline: true }),
        date: fields.text({ label: 'Date', description: 'e.g. 03/2026.' }),
        image: fields.text({ label: 'Image', description: 'Path under /public, e.g. /images/featured/posada.webp.' }),
        href: fields.text({ label: 'Link', description: 'https://… (opens in a new tab) or /page. Empty = shown but not clickable. Ignored when the project has a page of its own.' }),
        hoverVideo: fields.text({ label: 'Hover video', description: 'A file in public/videos, written as /videos/name.webm.' }),
        slug: fields.text({ label: 'Own page · address', description: 'The end of /work/…. Lowercase letters, numbers and hyphens. Empty = no page.' }),
        overview: fields.text({ label: 'Own page · overview', multiline: true, description: 'Empty shows the description above.' }),
        parts: fields.array(fields.text({ label: 'Part', multiline: true }), { label: 'Own page · parts (a bulleted list)', itemLabel: props => props.value }),
        closing: fields.text({ label: 'Own page · closing paragraph', multiline: true }),
        website: fields.text({ label: 'Own page · live site', description: 'https://… Empty hides the Link line.' }),
        gallery: fields.array(fields.text({ label: 'Picture or video path' }), { label: 'Own page · gallery', description: 'Laid out one wide, then two tall, in turn. A .webm or .mp4 plays as video. After the path: #contain shows it whole on white (for work drawn on a white page), #x=30 puts the crop 30% from the left. An empty entry holds a place.', itemLabel: props => props.value || '(placeholder)' }),
        art: fields.text({ label: 'Own page · panel graphic', description: 'The picture in the dot panel (a transparent webp or png). With a model below it is the poster: shown on phones and while the model loads, so render it from the model. Empty shows none.' }),
        model: fields.text({ label: 'Own page · panel 3D model', description: 'A .glb under /public, e.g. /models/eagle.glb. Drawn live over the picture on desktop. Empty = the picture only.' }),
        modelClip: fields.text({ label: 'Own page · panel 3D model · animation clip', description: 'The clip to loop, by its name in the file (e.g. WS_Swim_Cruise_Loop). Empty = the first one.' }),
        testimonial: fields.object({
          quote: fields.array(fields.text({ label: 'Line' }), { label: 'Quote, one entry per line (each sits on its own band)', itemLabel: props => props.value || '(empty)' }),
          name: fields.text({ label: 'Name' }),
          role: fields.text({ label: 'Role' }),
          portrait: fields.text({ label: 'Portrait', description: 'A picture under /public, e.g. /images/la-posada/portrait.png.' }),
        }, { label: 'Own page · testimonial (under the project)' }),
      }), {
        label: 'Featured projects',
        description: 'The project cards under the FEATURED PROJECTS title, in this order. Two show at a time: scrolling brings the next pair in from the bottom. Leave Image empty for a placeholder block.',
        itemLabel: props => props.fields.title.value,
      }),
      logosLabel: fields.text({ label: 'Logo strip · label', description: 'The line under the logo strip.' }),
      logos: fields.array(fields.object({
        id: fields.select({ label: 'Logo', options: [{ label: 'Oberá', value: 'obera' }, { label: 'TPG Mayorista', value: 'tpg' }, { label: 'La Posada Del Tano', value: 'posada' }, { label: 'Becerro Inmobiliaria', value: 'becerro' }, { label: 'Quiero misREDES', value: 'quiero' }], defaultValue: 'obera' }),
        name: fields.text({ label: 'Name', description: 'Read out by screen readers.', validation: { isRequired: true } }),
        href: fields.text({ label: 'Link', description: 'https://… (opens in a new tab) or /page (stays in the site). Leave empty until the link is ready: the logo is then shown but not clickable.' }),
      }), {
        label: 'Logo strip',
        description: 'The infinite horizontal logo scroller under the second frame, in this order.',
        itemLabel: props => props.fields.name.value,
      }),
      services: fields.array(
        fields.object({
          slug: fields.text({ label: 'Page address', description: 'The end of /services/…. Lowercase letters, numbers and hyphens.', validation: { isRequired: true } }),
          title: fields.text({ label: 'Name', validation: { isRequired: true } }),
          text: fields.text({ label: 'Description', multiline: true, validation: { isRequired: true } }),
          image: fields.text({ label: 'Image path', description: 'A file under public, e.g. /images/services/dot-type.png.' }),
          video: fields.text({ label: 'Video path (replaces the image)', description: 'A file in public/videos, written as /videos/name.webm. Shot on black.' }),
          statementLabel: fields.text({ label: 'Own page · statement label', description: 'The white words before the statement, e.g. The DNA.' }),
          statement: fields.text({ label: 'Own page · statement', multiline: true, description: 'Empty shows the description above.' }),
          projectTag: fields.text({ label: 'Own page · projects with this service', description: 'Featured projects whose Services field contains this text are listed.' }),
          steps: fields.array(fields.object({
            title: fields.text({ label: 'Title (numbered automatically)', validation: { isRequired: true } }),
            text: fields.text({ label: 'Text', multiline: true, validation: { isRequired: true } }),
            detail: fields.text({ label: 'Extra text (shown when the row is clicked open)', multiline: true, description: 'Empty = no extra text.' }),
            model: fields.select({ label: '3D model on the dot plate', description: 'Shown when the row is hovered.', options: [{ label: 'None', value: '' }, { label: 'Colony (grows)', value: 'colony' }, { label: 'Bee (hovers)', value: 'bee' }, { label: 'Hive with bees', value: 'hive' }], defaultValue: '' }),
            still: fields.text({ label: 'Still for phones and touch screens', description: 'A file under public. They show this instead of the 3D.' }),
          }), { label: 'Own page · steps', itemLabel: props => props.fields.title.value }),
        }),
        { label: 'Services page · services', description: 'Two per screen, in this order.', itemLabel: props => props.fields.title.value },
      ),
      workText: fields.text({ label: 'Work page · opening headline', multiline: true, validation: { isRequired: true } }),
      traits: fields.array(
        fields.object({
          word: fields.text({ label: 'Word (underlined)', validation: { isRequired: true } }),
          text: fields.text({ label: 'Sentences after it', multiline: true, validation: { isRequired: true } }),
          video: fields.text({ label: 'Video path (empty shows a placeholder)', description: 'A file in public/videos, written as /videos/name.webm. Shot on black.' }),
        }),
        { label: 'About · second screen', itemLabel: props => props.fields.word.value },
      ),
      whoLabel: fields.text({ label: 'Third frame · label', validation: { isRequired: true } }),
      whoText: fields.text({ label: 'Third frame · text', multiline: true, validation: { isRequired: true } }),
      whoTag: fields.text({ label: 'Third frame · closing line', validation: { isRequired: true } }),
      clients: fields.array(fields.text({ label: 'Client', validation: { isRequired: true } }), {
        label: 'Client list',
        description: 'The names in the skull frame, top to bottom. Hovering one turns it white and brings it in front of the skull.',
        itemLabel: props => props.value,
      }),
    }),
  },
})
