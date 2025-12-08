<template>
  <v-container class="py-12 text-center">
    <v-progress-circular indeterminate color="primary" size="48" />
    <div class="mt-3 text-body-2">{{ t('auth.signingIn') }}</div>
    <v-alert v-if="error" class="mt-4" type="error" variant="tonal" density="comfortable">
      {{ error }}
    </v-alert>
  </v-container>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useApi, setAuthToken } from '../composables/useApi';
import { useAuth } from '../composables/useAuth';

const route = useRoute();
const router = useRouter();
const { api } = useApi();
const { setUserProfile } = useAuth();
const error = ref('');
const { t } = useI18n();

onMounted(async () => {
  const token = route.query.token as string | undefined;
  if (!token) {
    error.value = t('auth.missingToken');
    return;
  }
  try {
    setAuthToken(token);
    const me = await api.get('/users/me').then((res) => res.data).catch(() => null);
    if (me) setUserProfile(me);
    router.replace('/library');
  } catch (_e) {
    error.value = t('auth.finalizeLoginFailed');
  }
});
</script>
