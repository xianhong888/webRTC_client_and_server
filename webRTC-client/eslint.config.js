import pluginVue from 'eslint-plugin-vue'
import vueTsEslintConfig from '@vue/eslint-config-typescript'
import globals from 'globals'

export default [
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  // Vue 文件的规则
  ...pluginVue.configs['flat/recommended'],
  // Vue 中 TypeScript 的规则
  ...vueTsEslintConfig(),
  {
    // 全局变量配置：标记浏览器 API（console, HTMLVideoElement 等）为已知
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // 未定义的变量报错（onMounted 没 import 就会报红）
      'no-undef': 'error',
      // 关闭模板风格相关的警告（不强制换行、缩进之类的）
      'vue/max-attributes-per-line': 'off',
      'vue/html-self-closing': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-indent': 'off',
      'vue/first-attribute-linebreak': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'vue/attributes-order': 'off',
    },
  },
]
