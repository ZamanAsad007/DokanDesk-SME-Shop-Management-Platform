import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { enTranslations } from './en';
import { bnTranslations } from './bn';

export type AppLanguage = 'en' | 'bn';

const LANG_STORAGE_KEY = 'dokandesk_lang';

function resolveInitialLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  const stored = localStorage.getItem(LANG_STORAGE_KEY);
  return stored === 'bn' ? 'bn' : 'en';
}

if (!i18n.isInitialized) {
  const initialLang = resolveInitialLanguage();
  void i18n.use(initReactI18next).init({
    resources: {
      en: { translation: enTranslations },
      bn: { translation: bnTranslations },
    },
    lng: initialLang,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false,
    },
  });

  if (typeof document !== 'undefined') {
    document.documentElement.lang = initialLang;
  }
}

export async function setAppLanguage(lang: AppLanguage): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  await i18n.changeLanguage(lang);
}

export default i18n;
