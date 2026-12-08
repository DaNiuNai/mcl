import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginReact from 'eslint-plugin-react'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginReactRefresh from 'eslint-plugin-react-refresh'

export default defineConfig(
  { ignores: ['.tmp/**', '**/node_modules', '**/dist', '**/out'] },
  tseslint.configs.recommended,
  eslintPluginReact.configs.flat.recommended,
  eslintPluginReact.configs.flat['jsx-runtime'],
  {
    settings: {
      react: {
        version: 'detect'
      }
    }
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': eslintPluginReactHooks,
      'react-refresh': eslintPluginReactRefresh
    },
    rules: {
      ...eslintPluginReactHooks.configs.recommended.rules,
      ...eslintPluginReactRefresh.configs.vite.rules
    }
  },
  // Registry components infer their return types and export their variants beside the component.
  {
    files: [
      'src/renderer/src/components/ui/*.tsx',
      'src/renderer/src/hooks/use-highlighted-code.ts',
      'src/renderer/src/hooks/use-mobile.ts',
      'src/renderer/src/lib/highlighter.tsx'
    ],
    rules: {
      '@typescript-eslint/explicit-function-return-type': 'off',
      'react/jsx-uses-react': 'error',
      'react-refresh/only-export-components': 'off'
    }
  },
  {
    files: ['src/renderer/src/components/ui/calendar.tsx'],
    rules: { 'react/prop-types': 'off' }
  },
  {
    files: ['src/renderer/src/components/ui/carousel.tsx', 'src/renderer/src/hooks/use-mobile.ts'],
    rules: { 'react-hooks/set-state-in-effect': 'off' }
  },
  eslintConfigPrettier
)
