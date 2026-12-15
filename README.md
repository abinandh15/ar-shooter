# AR Shooter (v1)

Phone-vs-phone AR shooting web game. The rear camera is the view; on-device AI (MediaPipe Pose) finds people; put the crosshair on someone and fire.

## Play online

**https://abinandh15.github.io/ar-shooter/**: open it on both phones (any network). One phone creates a room, the other joins with the code. The phones connect directly to each other (WebRTC via PeerJS), and every push to `main` redeploys the site.

## Run locally

```
npm install
npm start
```

The server prints:
- `http://localhost:8080`: desktop. Add `?mock` for a fake scene with moving people (no camera needed), and `&debug` to draw the hit zones.
- Add `?relay` to use the local server's WebSocket relay for rooms instead of PeerJS (LAN play without internet).
- `https://<your-PC-IP>:8443`: open this on phones connected to the **same Wi-Fi** as the PC. Accept the certificate warning (Advanced → Proceed). On first run Windows may ask to allow Node through the firewall: allow it on Private networks.

## Play

- **Practice:** solo; shoot anyone, and hits/damage are counted.
- **Create 1v1 room:** shows a 4-letter code. The other phone taps **Join** with that code.
- Each player starts with 100 HP; the shooter's phone decides hits, and the victim's phone applies damage.
- Headshot ×2, body ×1, arms/legs ×0.6.

| Gun | Damage | Notes |
|---|---|---|
| Pistol | 20 | semi-auto, 12 rounds |
| SMG | 8 | hold to spray, 30 rounds |
| Shotgun | 11 per pellet, 8 pellets | spread, weaker at range |
| Sniper | 70 | 🔍 scope (2.6× zoom), 5 rounds |

Desktop keys: Space/click fires, 1–4 switch gun, R reloads, Z or right-click toggles the scope.

## Known v1 limits

- **Anyone on camera counts as the opponent.** In a room, hitting a bystander also damages the other player.
- Rooms are 1v1 (a third phone gets "room full").
- Vibration only works on Android.
