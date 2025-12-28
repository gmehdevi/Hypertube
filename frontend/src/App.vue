<template>
  <v-app>
    <MainLayout>
      <RouterView />
    </MainLayout>
    <footer class="app-footer-spacer" aria-hidden="true" />
  </v-app>
</template>

<script setup lang="ts">
import { RouterView } from 'vue-router';
import MainLayout from './layouts/MainLayout.vue';
</script>

<style scoped>
.app-footer-spacer {
  height: 1px;
  overflow: hidden;
}
</style>
