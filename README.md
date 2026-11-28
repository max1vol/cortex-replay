# Cortex Relay

**A computer-use agent for simulated robotic neurosurgery rehearsal.** Cortex Relay gives training lab instructors a way to hand off virtual lead-route checks and robotic motion rehearsal, then review what the agent did with a case-specific record. Built for H Company’s London Computer Use Agents Hackathon and inspired by Cortex Brain Studio’s sEEG planner.

[Watch the demo video](https://www.youtube.com/shorts/1NKLiXwSBps) · [Open the live run replay in H Platform](https://platform.hcompany.ai/agents/sessions/e59887a9-d91d-41c1-a2ca-5117967973ca) (workspace access required)

## Live result

In the credentialed **SIM-014** run, the H Workstation agent operated the simulator through visible Chrome controls. It found Lead A’s direct route blocked, selected the alternate, and rechecked both leads. It commanded Arm B only after the simulator displayed Arm A at its target. Both virtual arms reached their targets. The run ended at instructor review, and the simulator’s exported record independently confirmed the order of the commands and arrivals.

## What shipped

- **Agent control.** The H Agents API launches an ephemeral Workstation with a self-contained simulator bundle. The model reads the interface and issues individual browser commands based on the route checks and arm feedback.
- **Robot rehearsal.** The interface shows separate commands, target states, and progress for each virtual arm. The operator can hold motion or reset the rehearsal, and blocked routes keep both arms parked.
- **Review evidence.** Agent View shows the browser session. Cortex Relay compares the exported simulator record with the agent’s report, including the case, route, target count, and command order.
- **Demo coverage.** Three cases exercise a clear direct route, a recoverable obstruction, and a blocked rehearsal with zero motion commands. A rules-based local controller is available for offline rehearsals.

## Surgical robotics rehearsal

Cortex Relay rehearses virtual lead routing and independent robotic arm motion on a synthetic brain phantom. The simulator checks route clearance, tracks each arm’s arrival individually, and gives the instructor motion hold and review controls. All geometry, targets, and arm movements are simulated.

## Run locally

Requires Node.js 22 or later. There are no packages to install.

```sh
node --env-file-if-exists=.env server.mjs
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173), select a training case, then choose **Run local controller**. The rules-based controller checks leads through the visible controls. When both routes clear, it moves Arm A, waits for its target status, then moves Arm B. Each arm command and arrival is recorded separately. **Hold motion** stops the controller and holds the moving arm. Use that arm’s command to resume manually, or reset the case. Export the JSON action log after both targets are reached or both Lead A routes fail.

## Run the H Workstation agent live

1. Create an API key in [H Platform](https://platform.hcompany.ai/settings/api-keys) and save it in the project’s local `.env` file.

   ```dotenv
   HAI_API_KEY=your_h_company_key
   ```

2. Start the local server with `node --env-file=.env server.mjs`. Select a case and open **H Workstation**. **Check H setup** verifies access to the Agents API and packages the seven simulator assets.
3. Choose **Start Workstation session** and **Open live Agent View** to watch the run. The launcher attaches the simulator to a fresh [H Workstation](https://hub.hcompany.ai/agents-api/workstation), where the agent serves it on loopback and operates the visible Chrome controls.
4. Return to **H Workstation** for the agent report and exported simulator record. The server checks the case, run ID, route checks, and ordered arm commands against the simulator record. Both must agree before **Mark cloud report reviewed** is available. The server retains the latest session for the life of the process.

The backend starts an inline agent with an ephemeral Workstation through the [H Company Agents API](https://hub.hcompany.ai/agents-api/quickstart). The agent receives the case and objective, reads the interface, and makes the route and motion decisions inside the simulation. Agent View carries the live browser replay, and the local panel collects activity and the run record within the free API key rate limit.

Run `node --test` to verify the Workstation request, simulator bundle, and exported-record checks for all three cases.

## Live demo

Ask a judge to choose one of the three synthetic cases. Show the Workstation browser in Agent View. Point out the individual commands and target states as the arms move. Finish at instructor review or show the action log entry explaining why both arms stayed parked. The rules-based local controller is available for rehearsing the demo.

| Case | Expected outcome |
| --- | --- |
| SIM-014 · Entry obstruction | Find a blocked direct route, clear the alternate, reach both targets. |
| SIM-015 · Open workspace | Keep the direct route, reach both targets. |
| SIM-016 · Target obstruction | Try both routes, leave both arms parked, report the blocker. |

## Phantom artwork

The built-in ImageGen tool generated the synthetic phantom. The viewport loads `dist/phantom.webp`, a 91 KB WebP with a transparent background. Canvas draws the virtual arms, geometry and motion over the image.

> Use case: scientific-educational. Asset for a dark robotic rehearsal simulator. Render an isolated synthetic training brain phantom as a premium, realistic 3D product cutout, viewed from exactly overhead in orthographic projection. Two full cerebral hemispheres of deliberately artificial, matte ceramic resin with detailed, varied natural-looking cortical folds, rounded relief, subtle porcelain microtexture, a clean central fissure running straight vertically, soft upper-left studio light and natural ambient occlusion in the grooves. Use cool pale lavender and desaturated slate-blue with subtle warm grey in highlights. Symmetrical elongated silhouette, approximately 88% as wide as tall, with the broader rounded rear at the bottom. The entire object is centered with sparse, even transparent margin. True transparent alpha background with no baked surface or ground shadow. Single object only. No blood, no exposed surgical tissue, no instruments, no base, no text, no annotations, no labels, no grids, no diagram lines, no border.

[Hackathon brief](https://luma.com/hcompany-6xo3) · [Cortex Brain Studio reference](https://cortex-brain-studio.vercel.app/lab.html#seeg-planner)
