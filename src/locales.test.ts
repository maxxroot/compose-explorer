import { describe, expect, it } from 'vitest'
import { ComposeError, parseCompose } from './compose'
import { preferredLanguage } from './locales'

describe('localization', () => {
  it('matches browser language variants in preference order and falls back to English', () => {
    expect(preferredLanguage(['de-DE', 'fr-CA', 'en-GB'])).toBe('fr')
    expect(preferredLanguage(['en-US', 'fr'])).toBe('en')
    expect(preferredLanguage(['de-DE'])).toBe('en')
    expect(preferredLanguage(['fr-FR'], 'en')).toBe('en')
    expect(preferredLanguage(['en'], 'fr')).toBe('fr')
    expect(preferredLanguage(['fr-FR'], 'unsupported')).toBe('fr')
  })

  it('returns warnings with both translations', () => {
    expect(parseCompose('services: { app: { depends_on: [unknown] } }').warnings).toEqual([
      { en: 'app: dependency "unknown" is not defined.', fr: 'app : la dépendance « unknown » n’est pas définie.' },
    ])
  })

  it('retains the translated parser error', () => {
    expect.assertions(2)
    try {
      parseCompose('services: {}')
    } catch (error) {
      expect(error).toBeInstanceOf(ComposeError)
      expect((error as ComposeError).translation.fr).toBe('La section services est vide.')
    }
  })
})
