'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  Leaf, Bug, Droplets, Mountain, Wind, CloudRain, CircleEllipsis, MapPin, Camera, LocateFixed,
} from 'lucide-react'
import { createClient } from '@/app/utils/supabase/client'
import { submitObservation } from '@/app/actions/field'
import { nearestZone, CATEGORIES, type Category } from '@/lib/field/validate'
import { CATEGORY_LABELS, SEVERITY_LABELS, bi } from '@/lib/field/labels'
import FieldMapClient from '@/app/components/map/FieldMapClient'

export interface FormZone {
  zoneId: string
  label: string
  lat: number | null
  lng: number | null
}

const ICONS: Record<Category, React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>> = {
  crop_health: Leaf, pest_disease: Bug, water: Droplets, soil: Mountain,
  smoke_air: Wind, flood_drought: CloudRain, other: CircleEllipsis,
}

type Gps =
  | { state: 'locating' }
  | { state: 'ok'; lat: number; lng: number; accuracy: number }
  | { state: 'error'; message: string }

const WATER_COLOURS = ['clear', 'green', 'brown', 'black', 'red', 'other'] as const
const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const

/** Resize to <=1600px JPEG q0.8. Re-encoding through a canvas also drops EXIF (incl. embedded GPS). */
async function resizePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unavailable')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.8),
  )
}

export default function ObservationForm({ userId, zones }: { userId: string; zones: FormZone[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  // One id per mounted form: a double tap or a retry can never create a duplicate row.
  const [clientId] = useState(() => crypto.randomUUID())

  const [gps, setGps] = useState<Gps>({ state: 'locating' })
  const [manual, setManual] = useState(false)
  const [manualLat, setManualLat] = useState('')
  const [manualLng, setManualLng] = useState('')

  const [zoneChoice, setZoneChoice] = useState<string | null>(null)
  const [category, setCategory] = useState<Category | null>(null)
  const [severity, setSeverity] = useState<1 | 2 | 3 | null>(null)
  const [m, setM] = useState<Record<string, unknown>>({})
  const [notes, setNotes] = useState('')
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const photoUrlRef = useRef<string | null>(null)

  const locate = useCallback(() => {
    setGps({ state: 'locating' })
    if (!('geolocation' in navigator)) {
      setGps({ state: 'error', message: 'This device has no GPS. Enter the position by hand. · GPS নেই, হাতে লিখুন।' })
      setManual(true)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ state: 'ok', lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy })
        if (pos.coords.accuracy > 100) setManual(true)
      },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED ? 'Location permission is off. Allow it, or enter the position by hand. · লোকেশন পারমিশন দিন।'
          : err.code === err.TIMEOUT ? 'GPS took too long. Try again or enter by hand. · GPS সময়সীমা শেষ।'
          : 'No GPS signal. Try again or enter by hand. · GPS সিগনাল নেই।'
        setGps({ state: 'error', message })
        setManual(true)
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    )
  }, [])

  useEffect(() => {
    // Defer one tick so the state resets inside locate() are not synchronous in the effect body.
    const t = setTimeout(locate, 0)
    return () => clearTimeout(t)
  }, [locate])

  useEffect(() => () => { if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current) }, [])

  // The position we will submit: typed-in values win when "enter by hand" is open and filled.
  const position = useMemo(() => {
    if (manual && manualLat && manualLng) {
      const lat = Number(manualLat), lng = Number(manualLng)
      if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng, accuracy: null as number | null, byHand: true }
    }
    if (gps.state === 'ok') return { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy, byHand: false }
    return null
  }, [manual, manualLat, manualLng, gps])

  // Suggested zone = nearest zone centre, until the worker picks one themselves.
  const autoZone = useMemo(() => {
    if (!position) return null
    const withCentre = zones.filter((z) => z.lat != null && z.lng != null)
      .map((z) => ({ zoneId: z.zoneId, lat: z.lat as number, lng: z.lng as number }))
    return nearestZone(position.lat, position.lng, withCentre)?.zoneId ?? (zones.length === 1 ? zones[0].zoneId : null)
  }, [position, zones])
  const zoneId = zoneChoice ?? autoZone ?? ''

  function pickCategory(c: Category) { setCategory(c); setM({}) }
  const setMeasure = (k: string, v: unknown) => setM((prev) => ({ ...prev, [k]: v }))

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    try {
      const blob = await resizePhoto(file)
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current)
      const url = URL.createObjectURL(blob)
      photoUrlRef.current = url
      setPhoto({ blob, url })
    } catch {
      setError('Could not read that photo. Try another. · ছবিটি পড়া যায়নি।')
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (pending) return
    setError(null)
    if (!position) return setError('Set your position first. · আগে অবস্থান দিন।')
    if (!zoneId) return setError('Choose a zone. · জোন বাছাই করুন।')
    if (!category) return setError('Choose what you are reporting. · কী রিপোর্ট করছেন বাছাই করুন।')
    if (!severity) return setError('Choose how serious it is. · কতটা গুরুতর বাছাই করুন।')

    startTransition(async () => {
      let photoPath: string | null = null
      if (photo) {
        photoPath = `${userId}/${clientId}.jpg`
        const { error: upErr } = await createClient().storage
          .from('field-photos')
          .upload(photoPath, photo.blob, { contentType: 'image/jpeg', upsert: true })
        if (upErr) {
          setError('Photo upload failed. Check your signal and try again, or remove the photo. · ছবি আপলোড হয়নি।')
          return
        }
      }

      const res = await submitObservation({
        clientId,
        lat: position.lat,
        lng: position.lng,
        gpsAccuracyM: position.accuracy,
        zoneId,
        category,
        severity,
        measurements: m,
        notes: notes || null,
        photoPath,
      })

      if (!res.success) { setError(res.error); return }
      router.push('/field?submitted=1')
    })
  }

  const chip = (selected: boolean): React.CSSProperties => ({
    minHeight: 48, padding: '0 14px', borderRadius: 'var(--radius-sm)', fontWeight: 600, fontSize: 15,
    border: `2px solid ${selected ? 'var(--brand)' : 'var(--line-strong)'}`,
    background: selected ? 'var(--brand-pale)' : 'var(--surface)', color: 'var(--ink)', cursor: 'pointer',
  })

  return (
    <form onSubmit={onSubmit} className="grid gap-5" noValidate>
      {/* 1 ── Location */}
      <section className="card grid gap-3" aria-labelledby="loc">
        <h2 id="loc" className="flex items-center gap-2"><MapPin size={18} aria-hidden /> 1. Where are you? · আপনি কোথায়?</h2>
        {gps.state === 'locating' && <p role="status">Finding your position… · অবস্থান খোঁজা হচ্ছে…</p>}
        {gps.state === 'ok' && !manual && (
          <p role="status">
            <span className="stat-badge stat-badge-safe">GPS ±{Math.round(gps.accuracy)} m</span>{' '}
            <span className="mono text-[13px]">{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</span>
          </p>
        )}
        {gps.state === 'error' && <div className="alert alert-warning" role="alert">{gps.message}</div>}
        {gps.state === 'ok' && gps.accuracy > 100 && (
          <div className="alert alert-warning">GPS is weak (±{Math.round(gps.accuracy)} m). Move to open sky, or enter the position by hand. · GPS দুর্বল।</div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" onClick={locate}><LocateFixed size={16} aria-hidden /> Try GPS again · আবার GPS</button>
          <button type="button" className="btn-ghost" onClick={() => setManual((v) => !v)}>
            {manual ? 'Hide manual entry' : 'Enter by hand · হাতে লিখুন'}
          </button>
        </div>
        {manual && (
          <FieldMapClient
            height={300}
            ariaLabel="Tap the map to set your position"
            picker={{
              value: position ? { lat: position.lat, lng: position.lng } : null,
              onChange: (lat, lng) => { setManualLat(lat.toFixed(6)); setManualLng(lng.toFixed(6)) },
            }}
          />
        )}
        {manual && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="lat">Latitude · অক্ষাংশ</label>
              <input id="lat" className="form-input" inputMode="decimal" placeholder="23.8103" value={manualLat} onChange={(e) => setManualLat(e.target.value)} />
            </div>
            <div>
              <label className="form-label" htmlFor="lng">Longitude · দ্রাঘিমাংশ</label>
              <input id="lng" className="form-input" inputMode="decimal" placeholder="90.4125" value={manualLng} onChange={(e) => setManualLng(e.target.value)} />
            </div>
          </div>
        )}
        <div>
          <label className="form-label" htmlFor="zone">Zone · জোন</label>
          <select id="zone" className="form-select" value={zoneId} onChange={(e) => setZoneChoice(e.target.value)}>
            <option value="" disabled>Choose a zone…</option>
            {zones.map((z) => <option key={z.zoneId} value={z.zoneId}>{z.label}</option>)}
          </select>
          {zones.length === 0 && <p className="mt-1 text-[13px] text-[var(--danger)]">No zones available. Ask an admin to assign you one.</p>}
          {autoZone && zoneChoice === null && <p className="mt-1 text-[13px] text-[var(--ink-3)]">Suggested from your position. Change it if wrong.</p>}
        </div>
      </section>

      {/* 2 ── Category */}
      <section className="card grid gap-3" aria-labelledby="cat">
        <h2 id="cat">2. What are you reporting? · কী রিপোর্ট করছেন?</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-labelledby="cat">
          {CATEGORIES.map((c) => {
            const Icon = ICONS[c]
            const selected = category === c
            return (
              <button key={c} type="button" role="radio" aria-checked={selected} onClick={() => pickCategory(c)}
                style={{ ...chip(selected), display: 'grid', gap: 4, justifyItems: 'center', padding: '10px 8px', minHeight: 84 }}>
                <Icon size={22} aria-hidden />
                <span style={{ fontSize: 13, lineHeight: 1.25, textAlign: 'center' }}>{CATEGORY_LABELS[c].en}<br />{CATEGORY_LABELS[c].bn}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* 3 ── Severity */}
      <section className="card grid gap-3" aria-labelledby="sev">
        <h2 id="sev">3. How serious? · কতটা গুরুতর?</h2>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="sev">
          {([1, 2, 3] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={severity === s} onClick={() => setSeverity(s)} style={chip(severity === s)}>
              {bi(SEVERITY_LABELS[s])}
            </button>
          ))}
        </div>
      </section>

      {/* 4 ── Measurements (only what applies to the category) */}
      {category && (category === 'water' || category === 'soil' || category === 'smoke_air' || category === 'crop_health' || category === 'pest_disease') && (
        <section className="card grid gap-3" aria-labelledby="meas">
          <h2 id="meas">4. Details (optional) · বিস্তারিত (ঐচ্ছিক)</h2>

          {category === 'water' && (
            <>
              <div>
                <label className="form-label" htmlFor="colour">Water colour · পানির রং</label>
                <select id="colour" className="form-select" value={(m.colour as string) ?? ''} onChange={(e) => setMeasure('colour', e.target.value || undefined)}>
                  <option value="">Not sure</option>
                  {WATER_COLOURS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-3" style={{ minHeight: 44 }}>
                <input type="checkbox" style={{ width: 22, height: 22 }} checked={m.odour === true} onChange={(e) => setMeasure('odour', e.target.checked)} /> Bad smell · দুর্গন্ধ
              </label>
              <label className="flex items-center gap-3" style={{ minHeight: 44 }}>
                <input type="checkbox" style={{ width: 22, height: 22 }} checked={m.fish_kill === true} onChange={(e) => setMeasure('fish_kill', e.target.checked)} /> Dead fish · মরা মাছ
              </label>
            </>
          )}

          {category === 'soil' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="form-label" htmlFor="ph">Soil pH (3–10)</label>
                <input id="ph" className="form-input" inputMode="decimal" value={(m.ph as string) ?? ''} onChange={(e) => setMeasure('ph', e.target.value === '' ? undefined : e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="ec">EC, dS/m (0–30)</label>
                <input id="ec" className="form-input" inputMode="decimal" value={(m.ec_ds_m as string) ?? ''} onChange={(e) => setMeasure('ec_ds_m', e.target.value === '' ? undefined : e.target.value)} />
              </div>
            </div>
          )}

          {category === 'smoke_air' && (
            <>
              <label className="flex items-center gap-3" style={{ minHeight: 44 }}>
                <input type="checkbox" style={{ width: 22, height: 22 }} checked={m.smoke_seen === true} onChange={(e) => setMeasure('smoke_seen', e.target.checked)} /> Smoke seen · ধোঁয়া দেখা গেছে
              </label>
              <div>
                <label className="form-label" htmlFor="dir">Smoke coming from · ধোঁয়া আসছে</label>
                <select id="dir" className="form-select" value={(m.from_direction as string) ?? ''} onChange={(e) => setMeasure('from_direction', e.target.value || undefined)}>
                  <option value="">Not sure</option>
                  {DIRECTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
            </>
          )}

          {(category === 'crop_health' || category === 'pest_disease') && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="form-label" htmlFor="pct">Plants affected, % (0–100)</label>
                <input id="pct" className="form-input" inputMode="numeric" value={(m.pct_plants_affected as string) ?? ''} onChange={(e) => setMeasure('pct_plants_affected', e.target.value === '' ? undefined : e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="stage">Growth stage · বৃদ্ধির ধাপ</label>
                <input id="stage" className="form-input" maxLength={40} value={(m.growth_stage as string) ?? ''} onChange={(e) => setMeasure('growth_stage', e.target.value || undefined)} />
              </div>
            </div>
          )}
        </section>
      )}

      {/* 5 ── Photo + notes */}
      <section className="card grid gap-3" aria-labelledby="ph">
        <h2 id="ph">5. Photo and notes (optional) · ছবি ও নোট</h2>
        <label className="btn-ghost" style={{ cursor: 'pointer' }}>
          <Camera size={18} aria-hidden /> {photo ? 'Change photo · ছবি বদলান' : 'Take or choose a photo · ছবি তুলুন'}
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="visually-hidden" />
        </label>
        {photo && (
          <div className="grid gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, not optimisable */}
            <img src={photo.url} alt="Preview of the photo you will send" style={{ maxHeight: 220, objectFit: 'contain', borderRadius: 'var(--radius-sm)', background: 'var(--surface-2)' }} />
            <button type="button" className="btn-ghost" onClick={() => setPhoto(null)}>Remove photo · ছবি সরান</button>
          </div>
        )}
        <div>
          <label className="form-label" htmlFor="notes">Notes · নোট ({notes.length}/1000)</label>
          <textarea id="notes" className="form-input" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </section>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      <button type="submit" className="btn-primary" disabled={pending} style={{ minHeight: 52, fontSize: 16 }}>
        {pending ? 'Sending… · পাঠানো হচ্ছে…' : 'Submit report · রিপোর্ট জমা দিন'}
      </button>
    </form>
  )
}
