import { useTranslation } from 'react-i18next'
export function useI18n(namespace?: string | string[]) { return useTranslation(namespace, { useSuspense: false }) }
