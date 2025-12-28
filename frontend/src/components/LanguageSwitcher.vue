<template>
  <v-select
    v-model="selected"
    :items="languageOptions"
    hide-details
    density="compact"
    variant="outlined"
    :style="{ maxWidth: isCompact ? '80px' : '150px' }"
    prepend-inner-icon="mdi-translate"
    @update:model-value="changeLanguage"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { UserProfile } from '@hypertube/shared/types';
import { useApi } from '../composables/useApi';
import { setLocalePreference, setUserProfile, useAuth } from '../composables/useAuth';
import { useDisplay } from 'vuetify';

const { user } = useAuth();
const { request } = useApi();
const { mdAndUp } = useDisplay();

const selected = ref<'en' | 'fr'>('en');

const preferred = computed(() => user.value?.preferredLanguage || null);

const isCompact = computed(() => !mdAndUp.value);

const languageOptions = computed(() =>
  isCompact.value
    ? [
        { title: 'EN', value: 'en' },
        { title: 'FR', value: 'fr' },
      ]
    : [
        { title: 'English', value: 'en' },
        { title: 'Français', value: 'fr' },
      ],
);

watch(
  preferred,
  (lang) => {
    if (lang && (lang === 'en' || lang === 'fr')) {
      selected.value = lang;
    }
  },
  { immediate: true },
);

const changeLanguage = async (lang: 'en' | 'fr') => {
  setLocalePreference(lang);
  if (user.value) {
    const updated = await request<UserProfile>('patch', `/users/${user.value.id}`, {
      data: { preferredLanguage: lang },
    });
    if (updated) {
      setUserProfile(updated);
    }
  }
};
</script>
