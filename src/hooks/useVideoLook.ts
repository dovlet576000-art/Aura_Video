import { useSyncExternalStore } from 'react'
import { getVideoLook, subscribeVideoLook, type VideoLook } from '@/utils/videoLook'

/** Текущая цветокоррекция картинки; обновляется во всех местах сразу. */
export function useVideoLook(): VideoLook { return useSyncExternalStore(subscribeVideoLook, getVideoLook, getVideoLook) }
