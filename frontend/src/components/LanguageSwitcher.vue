<template>
  <v-select
    v-model="selected"
    :items="languageOptions"
    hide-details
    density="compact"
    variant="outlined"
    style="max-width: 150px"
    prepend-inner-icon="mdi-translate"
    @update:model-value="changeLanguage"
  />
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { UserProfile } from '@hypertube/shared/types';
import { useApi } from '../composables/useApi';
import { setLocalePreference, setUserProfile, useAuth } from '../composables/useAuth';

const { user } = useAuth();
const { request } = useApi();

const languageOptions = [
  { title: 'English', value: 'en' },
  { title: 'Français', value: 'fr' },
];

const selected = ref<'en' | 'fr'>('en');

const preferred = computed(() => user.value?.preferredLanguage || null);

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
      setUserProfile(updated as any);
    }
  }
};
</script>
