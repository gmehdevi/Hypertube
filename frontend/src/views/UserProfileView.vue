<template>
  <v-card max-width="640" class="mx-auto my-8" elevation="3">
    <v-card-title>User profile</v-card-title>
    <v-card-text>
      <div class="d-flex ga-4 align-center">
        <v-avatar size="80">
          <v-img :src="profile?.avatarUrl || 'https://placehold.co/160x160?text=User'" />
        </v-avatar>
        <div>
          <div class="text-subtitle-1 font-weight-medium">{{ profile?.username || 'User' }}</div>
          <div class="text-caption text-medium-emphasis">
            {{ profile?.firstName }} {{ profile?.lastName }}
          </div>
        </div>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useApi } from '../composables/useApi';
import type { UserProfile } from '@hypertube/shared/types';

const route = useRoute();
const profile = ref<UserProfile | null>(null);
const { request } = useApi();

const loadProfile = async () => {
  const id = route.params.id as string;
  profile.value = await request<UserProfile>('get', `/users/${id}`);
};

onMounted(loadProfile);
</script>
