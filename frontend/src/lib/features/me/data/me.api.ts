import { getSession } from '$lib/db/couch';
import { serviceFetch } from '$lib/api/service';
import type { MyCard } from '../domain/my-card';
import type { MyAccessNotice } from '../domain/access-notice';

export const fetchMe = () => getSession();

export const fetchMyCard = () => serviceFetch<MyCard>('/api/v1/me/card');

export const fetchMyAccessNotice = () => serviceFetch<MyAccessNotice>('/api/v1/me/access-notice');
