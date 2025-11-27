<template>
  <v-container class="py-12">
    <v-row class="align-center">
      <v-col cols="12" md="6">
        <h1 class="text-h4 mb-4">{{ t('common.welcome') }}</h1>
        <p class="text-body-1 mb-6">
          Stream movies with instant start, subtitles, and multi-source search. Login or register to begin.
        </p>
        <div class="d-flex ga-3">
          <v-btn color="primary" :to="{ path: '/library' }">{{ t('common.browseLibrary') }}</v-btn>
          <v-btn variant="outlined" :to="{ path: '/register' }">{{ t('common.register') }}</v-btn>
        </div>
      </v-col>
      <v-col cols="12" md="6">
        <v-sheet class="pa-6" rounded elevation="3">
          <div class="text-subtitle-1 font-weight-medium mb-4">{{ t('common.quickLinks') }}</div>
          <v-list density="compact">
            <v-list-item :to="{ path: '/login' }" :title="t('common.login')" />
            <v-list-item :to="{ path: '/register' }" :title="t('common.createAccount')" />
            <v-list-item :to="{ path: '/library' }" :title="t('common.library')" />
          </v-list>
        </v-sheet>
      </v-col>
    </v-row>
  </v-container>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
</script>
