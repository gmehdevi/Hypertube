<template>
  <v-card max-width="720" class="mx-auto my-8" elevation="3">
    <v-card-title>My profile</v-card-title>
    <v-card-text>
      <v-form>
        <v-row>
          <v-col cols="12" md="4">
            <v-avatar size="120" class="mb-3">
              <v-img :src="avatarPreview || 'https://placehold.co/160x160?text=Avatar'" />
            </v-avatar>
            <v-file-input
              v-model="avatarFile"
              accept="image/png, image/jpeg, image/webp"
              label="Upload avatar"
              dense
              prepend-inner-icon="mdi-camera"
              @change="validateAvatar"
            />
          </v-col>
          <v-col cols="12" md="8">
            <v-row>
              <v-col cols="12" md="6">
                <v-text-field v-model="username" label="Username" />
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field v-model="email" label="Email" />
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field v-model="firstName" label="First name" />
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field v-model="lastName" label="Last name" />
              </v-col>
              <v-col cols="12" md="6">
                <v-select v-model="preferredLanguage" :items="languageOptions" label="Preferred language" />
              </v-col>
              <v-col cols="12">
                <v-textarea v-model="bio" label="Bio" />
              </v-col>
            </v-row>
          </v-col>
        </v-row>
        <v-btn color="primary" class="mt-4" :loading="loading" @click="save">Save changes</v-btn>
        <v-alert v-if="message" type="success" class="mt-2" density="compact" variant="tonal">
          {{ message }}
        </v-alert>
        <v-alert v-if="error" type="error" class="mt-2" density="compact" variant="tonal">
          {{ error }}
        </v-alert>
      </v-form>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAuth } from '../composables/useAuth';
import { useApi } from '../composables/useApi';
import type { UserProfile } from '@hypertube/shared/types';

const username = ref('');
const email = ref('');
const firstName = ref('');
const lastName = ref('');
const preferredLanguage = ref('en');
const bio = ref('');
const languageOptions = [
  { title: 'English', value: 'en' },
  { title: 'Français', value: 'fr' },
];
const avatarFile = ref<File | null>(null);
const message = ref('');
const error = ref('');
const { user, setUserProfile } = useAuth();
const { request, api, loading } = useApi();

const avatarPreview = computed(() => {
  if (avatarFile.value) return URL.createObjectURL(avatarFile.value);
  return user.value?.avatarUrl || '';
});

const validateAvatar = () => {
  error.value = '';
  if (!avatarFile.value) return;
  const file = avatarFile.value;
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    error.value = 'Only PNG, JPEG or WEBP images are allowed';
    avatarFile.value = null;
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    error.value = 'Image must be smaller than 2MB';
    avatarFile.value = null;
  }
};

const hydrate = (profile: UserProfile | null) => {
  if (!profile) return;
  username.value = profile.username;
  email.value = profile.email;
  firstName.value = profile.firstName || '';
  lastName.value = profile.lastName || '';
  preferredLanguage.value = profile.preferredLanguage || 'en';
  bio.value = (profile as any).bio || '';
};

const save = async () => {
  if (!user.value) return;
  error.value = '';
  message.value = '';
  let avatarUrl: string | undefined;
  if (avatarFile.value) {
    const form = new FormData();
    form.append('file', avatarFile.value);
    const res = await api.post('/users/me/avatar', form).catch(() => null);
    avatarUrl = res?.data?.avatarUrl;
  }
  const updated = await request<UserProfile>('patch', `/users/${user.value.id}`, {
    data: {
      username: username.value,
      email: email.value,
      firstName: firstName.value,
      lastName: lastName.value,
      preferredLanguage: preferredLanguage.value,
      bio: bio.value,
      avatarUrl,
    },
  });
  if (updated) {
    setUserProfile(updated);
    hydrate(updated);
    avatarFile.value = null;
    if (updated.avatarUrl) {
      avatarUrl = updated.avatarUrl;
    }
    message.value = 'Profile updated';
  } else {
    error.value = 'Failed to update profile';
  }
};

onMounted(() => {
  hydrate(user.value as UserProfile | null);
});
</script>
