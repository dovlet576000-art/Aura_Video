import { useEffect, useRef } from 'react'
import type { Track } from '@/types'
import type { PlayerApi } from '@/hooks/usePlayer'
import { setHandlers, setMetadata, setPlaybackActive, setPosition } from '@/utils/mediaSession'

export function useMediaSession(player: PlayerApi, track: Track | undefined): void {
  const ref = useRef(player)
  ref.current = player
  const duration = track?.duration ?? 0

  useEffect(() => {
    setHandlers({
      play: () => { if (!ref.current.playing) ref.current.togglePlay() },
      pause: () => { if (ref.current.playing) ref.current.togglePlay() },
      prev: () => ref.current.prev(),
      next: () => ref.current.next(),
      seekTo: t => ref.current.seek(t),
      seekBy: dt => ref.current.seek(Math.max(0, ref.current.position + dt))
    })
    return () => setHandlers(null)
  }, [])

  useEffect(() => {
    setMetadata(track ? { title: track.title, artist: track.artist, cover: track.cover } : null)
  }, [track?.id, track?.title, track?.artist, track?.cover]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setPlaybackActive(player.playing) }, [player.playing])
  useEffect(() => { setPosition(ref.current.position, duration, ref.current.speed) }, [player.playing, player.currentId, player.seekCount, player.speed, duration])
}
