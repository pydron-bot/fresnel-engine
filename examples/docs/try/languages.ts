import { language } from '../../../src/ui/localization';
import { element, type Example } from './panel';

const languages: Example = ({ select, range, say, view, watch }) => {
  const locale = select('Requested language', ['en', 'es-MX', 'fr']);
  const count = range('Trips', 0, 3, 1, 1);
  watch(() => {
    const selected = language(
      {
        locales: ['en', 'es'],
        lines: {
          trips: {
            en: { one: '{count} trip', other: '{count} trips' },
            es: { one: '{count} viaje', other: '{count} viajes' },
          },
        },
      },
      locale(),
    );
    const sample = element('strong', selected.text('trips', { count: count() }));
    sample.lang = selected.locale;
    view.replaceChildren(sample);
    say(locale() + ' → ' + selected.locale + (locale() === 'fr' ? ' · first language fallback' : ''));
  });
};
export default languages;
