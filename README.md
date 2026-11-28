# Kaki - 10,000 steps, without the workout

A voice walking buddy, built in one evening at the AI Voice Hackathon (Singapore, 28 Nov 2026).

**Live:** https://kaki-coral.vercel.app (add `?fresh=1` to start from the cover)

Singapore adults walk about 7,500 steps a day, and only one in six reaches 10,000 (Sumner et al., BMC Public Health
2018). Kaki fits the missing steps into the trip home. Tell it you've finished work: it asks about your day, works out
the steps you still need, and plans a scenic walk that ends at your train, so the walk from your home station gets you
past 10,000. On the way it tells you about the places you pass, from sourced facts a research agent gathered ahead of
you, so the voice never waits. A friend can join, and Kaki picks where your two paths meet. The app's colours follow
the real sky from your phone's clock and location.

## How it works

Maps and GPS, a researcher, and a voice.

- **Voice:** the OpenAI Realtime API over WebRTC, straight from the browser. A small server route (`api/session.js`)
  mints a short-lived key, so the real API key never reaches the page.
- **Turn-taking:** semantic VAD set to "low" eagerness, and Kaki is never cut off by your voice: it finishes its
  sentence, then answers once with everything you said meanwhile. Tap the orb to interrupt on purpose.
- **Tools the voice calls:** your steps, a walk planned to your step target that ends at transit, the story of a
  place, the phone's context (time, place, light), and a draft for a work email.
- **Research runs ahead:** when you reach a place, the page hands Kaki the facts already gathered, so it speaks
  straight away. Every fact comes from a primary source; companies that moved out are told as "used to be here".
- **Map:** Leaflet with OpenStreetMap tiles. Play walks the route on stage; Live walk follows your phone's GPS.

## Run it

No dependencies and no build step.

```
cp .env.example .env      # put your OpenAI API key in .env
node dev-server.mjs       # then open http://localhost:3000
```

Deploy: `vercel deploy --prod`, with `OPENAI_API_KEY` set in the Vercel project's Environment Variables.

## What is real and what is demo data tonight

- Real: the live voice conversation, the sourced place facts, Live GPS tracking, the sky colours.
- Demo data: today's step count (2,140), the prepared Rail Corridor route ending at Bishan, the simulated friend Sam
  and the simulated work email (drafted, never sent).

Map data (c) OpenStreetMap contributors.
