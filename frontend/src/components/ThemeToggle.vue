<template>
  <v-btn icon variant="text" :title="`Theme: ${current}`" @click="toggle">
    <v-icon v-if="current === 'light'">mdi-white-balance-sunny</v-icon>
    <v-icon v-else-if="current === 'dark'">mdi-moon-waxing-crescent</v-icon>
    <v-icon v-else>mdi-weather-sunset</v-icon>
  </v-btn>
</template>

<script setup lang="ts">
import { useThemeSwitcher } from '../composables/useTheme';

const { current, toggle } = useThemeSwitcher();
</script>
