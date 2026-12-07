import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { SttError } from '@/domain/stt'

// Pavol, 20 Nov: "the microphone lit up, but nothing happened … I need a really live feedback
// where I see, yes, what I'm talking is being captured. And if it is not, then I need to know
// that immediately." And: "I did not like this stressful thing that waits for silence."

const analytics = vi.hoisted(() => ({ keyAction: vi.fn() }))
vi.mock('@/analytics', () => analytics)
const fake = await vi.hoisted(async () => (await import('@/test/fakeCapture')).fakeCaptures())
vi.mock('@/domain/capture', async (orig) => ({ ...(await orig<object>()), openCapture: fake.openCapture }))
vi.mock('@/domain/stt', async (orig) => ({ ...(await orig<object>()), recordingSupported: () => true }))

const { MicButton } = await import('./MicButton')
const { captureStatus } = await import('./Capture')
const { FLAME_REST, flameStep, flameTransform } = await import('./Candle')

function Field({ start = '' }: { start?: string }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <textarea aria-label="idea" value={value} onChange={(e) => setValue(e.target.value)} />
      <MicButton value={value} onChange={setValue} label="your idea" />
    </>
  )
}
const field = () => screen.getByLabelText('idea') as HTMLTextAreaElement
const mic = () => screen.getByTestId('mic')
const status = () => screen.getByTestId('capture-status')
const open = async () => {
  fireEvent.click(mic())
  await act(async () => {})
}

beforeEach(() => {
  vi.useFakeTimers()
  fake.reset()
  analytics.keyAction.mockClear()
})
afterEach(() => vi.useRealTimers())

describe('MicButton: the state in words, at once', () => {
  it('opens the mic inside the tap and says it is waiting while the permission prompt is up', async () => {
    fake.state.hold = true
    render(<Field />)
    expect(mic()).toHaveTextContent('Tap and talk')
    fireEvent.click(mic())
    expect(fake.openCapture).toHaveBeenCalledTimes(1) // before the click returned
    expect(status()).toHaveTextContent('Waiting for the microphone. Nothing is recorded yet.')
    expect(mic()).toHaveTextContent('Finish')

    await act(async () => fake.state.release[0]!())
    expect(status()).toHaveTextContent('Recording. Say something when you are ready.')
    expect(screen.getByTestId('thread')).toBeInTheDocument()
    expect(screen.getByTestId('candle')).toBeInTheDocument()
  })

  it('says it can hear him once sound comes in', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().speak())
    act(() => vi.advanceTimersByTime(300))
    expect(status()).toHaveTextContent('Recording. I can hear you.')
  })

  // Review of PR #40: the warning used to show whenever he thought before speaking.
  it('a quiet room while he thinks, however long, is not a fault: the plain sentence, and no event', async () => {
    render(<Field />)
    await open()
    act(() => vi.advanceTimersByTime(10_000))
    expect(status()).toHaveTextContent('Recording. Say something when you are ready.')
    expect(status()).not.toHaveClass('text-clay-400')
    expect(analytics.keyAction).not.toHaveBeenCalled()
  })

  it('a flat input for 3 s: names the input, says what to do, and logs the reason once', async () => {
    render(<Field />)
    await open()
    fake.last().flat = 2500
    act(() => vi.advanceTimersByTime(300))
    expect(status()).toHaveTextContent('Recording. Say something when you are ready.')
    fake.last().flat = 3100
    act(() => vi.advanceTimersByTime(300))
    expect(status()).toHaveTextContent('I can’t hear anything from “Desk microphone”. Check the input, or speak up.')
    act(() => vi.advanceTimersByTime(10_000))
    expect(analytics.keyAction.mock.calls.filter((c) => c[1]?.reason === 'heard_nothing')).toEqual([
      ['mic_failed', { engine: 'meter', reason: 'heard_nothing' }],
    ])
    // The moment sound arrives, the sentence changes.
    fake.last().flat = 0
    act(() => fake.last().speak())
    act(() => vi.advanceTimersByTime(300))
    expect(status()).toHaveTextContent('Recording. I can hear you.')
  })

  it('paused audio has its own sentence, and a tap wakes it', async () => {
    render(<Field />)
    await open()
    fake.last().running = false
    act(() => vi.advanceTimersByTime(300))
    expect(status()).toHaveTextContent('The browser has paused audio')
    // A touch pointerdown is not a user activation (WebKit): only the click wakes it.
    fireEvent.pointerDown(document.body)
    expect(fake.last().wake).not.toHaveBeenCalled()
    fireEvent.click(document.body)
    expect(fake.last().wake).toHaveBeenCalledTimes(1)
  })

  it('a blocked mic and a missing one each get their sentence, and are logged', async () => {
    fake.state.reject = new SttError('denied')
    render(<Field />)
    await open()
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone is blocked for this site.')
    expect(screen.getByRole('alert')).toHaveTextContent('Or type your answer')
    expect(analytics.keyAction).toHaveBeenCalledWith('mic_failed', { engine: 'mic', reason: 'denied' })
    expect(mic()).toHaveTextContent('Tap and talk')

    fake.state.reject = new SttError('no_mic')
    await open()
    expect(screen.getByRole('alert')).toHaveTextContent('No microphone found on this device.')
  })
})

describe('MicButton: no waiting for silence', () => {
  it('a long pause ends nothing: it records until he taps Finish', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().speak())
    act(() => vi.advanceTimersByTime(300))
    fake.last().loud = 0
    act(() => vi.advanceTimersByTime(5 * 60_000)) // five minutes of thinking
    expect(fake.last().finish).not.toHaveBeenCalled()
    expect(fake.last().cancel).not.toHaveBeenCalled()
    expect(mic()).toHaveTextContent('Finish')
    expect(status()).toHaveTextContent('Recording. Take your time.')

    await act(async () => fireEvent.click(mic()))
    expect(fake.last().finish).toHaveBeenCalledTimes(1)
    expect(mic()).toHaveTextContent('Tap and talk')
  })
})

describe('MicButton: the words are his to correct', () => {
  it('each piece is added after what he typed, as it arrives', async () => {
    render(<Field start="Pilot the tier" />)
    await open()
    act(() => fake.last().say('with ten customers'))
    expect(field().value).toBe('Pilot the tier with ten customers')
    act(() => fake.last().say('before the summer'))
    expect(field().value).toBe('Pilot the tier with ten customers before the summer')
  })

  it('a second recording adds to the text he corrected by hand', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().say('we have no engineers'))
    await act(async () => fireEvent.click(mic()))
    fireEvent.change(field(), { target: { value: 'We have two engineers.' } })

    await open()
    expect(fake.all).toHaveLength(2)
    act(() => fake.last().say('and no designer'))
    expect(field().value).toBe('We have two engineers. and no designer')
  })

  it('what he types while it records is kept: a later piece lands after it', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().say('first'))
    fireEvent.change(field(), { target: { value: 'First, corrected.' } })
    act(() => fake.last().say('second'))
    expect(field().value).toBe('First, corrected. second')
  })

  it('shows the words still forming and "Writing it down…" while a part is with the gateway', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().sink.onInterim?.('we have no'))
    expect(screen.getByTestId('capture-interim')).toHaveTextContent('we have no')
    act(() => fake.last().ev.onPending(1))
    expect(screen.getByTestId('capture-writing')).toHaveTextContent('Writing it down…')
    await act(async () => fireEvent.click(mic()))
    expect(mic()).toBeDisabled() // the last part is still being written down
    act(() => fake.all[0]!.ev.onPending(0))
    expect(mic()).toHaveTextContent('Tap and talk')
  })

  it('a part that failed is said in words and logged; a recovered engine is only logged', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().ev.onProblem('browser', 'network', true))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(analytics.keyAction).toHaveBeenCalledWith('mic_failed', { engine: 'browser', reason: 'network', recovered: true })
    act(() => fake.last().ev.onProblem('server', 'network', false))
    expect(screen.getByRole('alert')).toHaveTextContent('Part of what you said could not be written down.')
    expect(analytics.keyAction).toHaveBeenCalledWith('mic_failed', { engine: 'server', reason: 'network' })
  })

  it('the gateway refuses for the day: the recording stops and says so, not "I can hear you" beside an alert', async () => {
    render(<Field start="kept" />)
    await open()
    act(() => fake.last().speak())
    act(() => fake.last().ev.onProblem('server', 'quota', false))
    expect(fake.last().cancel).toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Voice input has reached today’s limit.')
    expect(screen.queryByTestId('capture-status')).toBeNull()
    expect(mic()).toHaveTextContent('Tap and talk')
    expect(field().value).toBe('kept')
  })

  it('a recorder that will not start again: the recording stops, earlier parts are written down, one tap carries on', async () => {
    render(<Field />)
    await open()
    await act(async () => fake.last().ev.onProblem('server', 'recorder', false))
    expect(fake.last().finish).toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone stopped. Tap to carry on.')
    expect(screen.queryByTestId('capture-status')).toBeNull()
    expect(mic()).toHaveTextContent('Tap and talk')
  })

  it('tells its host while it records or writes down, so the host can hold its send button', async () => {
    const onBusy = vi.fn()
    const { unmount } = render(<MicButton value="" onChange={() => {}} label="x" onBusy={onBusy} />)
    expect(onBusy).toHaveBeenLastCalledWith(false)
    await open()
    expect(onBusy).toHaveBeenLastCalledWith(true)
    act(() => fake.last().ev.onPending(1))
    await act(async () => fireEvent.click(mic()))
    expect(onBusy).toHaveBeenLastCalledWith(true) // a part is still being written down
    act(() => fake.all[0]!.ev.onPending(0))
    expect(onBusy).toHaveBeenLastCalledWith(false)
    await open()
    unmount()
    expect(onBusy).toHaveBeenLastCalledWith(false)
    expect(fake.last().finish).toHaveBeenCalled() // gone from the screen: finished, not dropped
  })

  it('sound but no words at all: says so after Finish', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().speak())
    await act(async () => fireEvent.click(mic()))
    expect(screen.getByRole('alert')).toHaveTextContent('I heard sound but no words.')
  })
})

describe('MicButton: the mic is taken away when he leaves the page', () => {
  it('keeps the words, finishes what was recorded, says so, and the next tap carries on and adds', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().say('before I left'))
    await act(async () => fake.last().lose())
    expect(fake.last().finish).toHaveBeenCalledTimes(1) // the part already recorded is written down
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone stopped when you left the page. Tap to carry on.')
    expect(analytics.keyAction).toHaveBeenCalledWith('mic_failed', { engine: 'mic', reason: 'lost_ended', away: true, muted: false, state: 'ended' })
    expect(mic()).toHaveTextContent('Tap and talk')
    expect(field().value).toBe('before I left')
    act(() => fake.all[0]!.say('and the part being written down'))

    await open() // no reload: a tap opens a new mic
    expect(fake.all).toHaveLength(2)
    expect(screen.queryByRole('alert')).toBeNull()
    act(() => fake.last().say('after I came back'))
    expect(field().value).toBe('before I left and the part being written down after I came back')
  })

  // 20 Nov, Firefox on Android: mic_failed lost_muted 4 s after Talk opened, the page in view.
  it('a mute with the page in view opens the mic again by itself once; a second one is said', async () => {
    render(<Field />)
    await open()
    act(() => fake.last().say('first words'))
    await act(async () => fake.last().mute())
    expect(fake.all).toHaveLength(2) // reopened without a tap
    expect(fake.all[0]!.finish).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(mic()).toHaveTextContent('Finish')
    expect(analytics.keyAction).toHaveBeenCalledWith('mic_failed', { engine: 'mic', reason: 'lost_muted', away: false, muted: true, state: 'live', reopen: true })
    act(() => fake.last().say('and more'))
    expect(field().value).toBe('first words and more')
    await act(async () => fake.last().mute())
    expect(fake.all).toHaveLength(2)
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone stopped. Tap to carry on.')
  })

  it('lost with the page in view (unplugged) does not claim he left', async () => {
    render(<Field />)
    await open()
    await act(async () => fake.last().lose(false))
    expect(screen.getByRole('alert')).toHaveTextContent('The microphone stopped. Tap to carry on.')
  })
})

describe('captureStatus and the flame', () => {
  const live = { state: 'live' as const, running: true, heard: true, flatMs: 0, quietMs: 0, label: 'Desk microphone' }
  it('one sentence per state', () => {
    expect(captureStatus({ ...live, state: 'asking' }).text).toBe('Waiting for the microphone. Nothing is recorded yet.')
    expect(captureStatus(live).text).toBe('Recording. I can hear you.')
    expect(captureStatus({ ...live, heard: false, flatMs: 3001 })).toMatchObject({
      tone: 'bad',
      deaf: true,
      text: 'I can’t hear anything from “Desk microphone”. Check the input, or speak up.',
    })
    expect(captureStatus({ ...live, heard: false }).text).toBe('Recording. Say something when you are ready.')
    expect(captureStatus({ ...live, flatMs: 3001 }).deaf).toBe(true) // an input that goes dead after he spoke
    expect(captureStatus({ ...live, running: false }).tone).toBe('bad')
  })

  it('the flame does not grow with volume: a breath pushes it over and down a little, and it comes back', () => {
    const pose = (s: typeof FLAME_REST, t: number) => /skewX\((-?[\d.]+)deg\) scaleY\(([\d.]+)\)/.exec(flameTransform(s, t))!.slice(1).map(Number) as [number, number]
    // The loudest voice there is, held for ten seconds: a few percent, a few degrees.
    let s = FLAME_REST
    for (let i = 0; i < 600; i++) {
      s = flameStep(s, 1, i < 3 ? 0 : 1, 1 / 60)
      const [skew, tall] = pose(s, i / 60)
      expect(Math.abs(skew)).toBeLessThanOrEqual(5.81)
      expect(tall).toBeLessThanOrEqual(1.043)
      expect(tall).toBeGreaterThanOrEqual(0.93)
    }
    // An onset (a sound louder than the level before it) pushes the flame; a steady level does not.
    const pushed = flameStep(flameStep(FLAME_REST, 0.3, 0, 1 / 60), 0.3, 0, 1 / 60)
    expect(pushed.x).toBeGreaterThan(0)
    expect(pose(pushed, 0)[1]).toBeLessThan(1) // over and down, not up
    expect(flameStep(FLAME_REST, 0.3, 0.3, 1 / 60).x).toBe(0)
    // Quiet again: the spring brings it back to rest.
    s = pushed
    for (let i = 0; i < 300; i++) s = flameStep(s, 0, 0, 1 / 60)
    expect(Math.abs(s.x)).toBeLessThan(0.001)
    expect(s.slow).toBeLessThan(0.001)
  })
})
