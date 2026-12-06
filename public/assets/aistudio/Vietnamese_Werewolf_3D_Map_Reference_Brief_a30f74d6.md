# Vietnamese 3D Werewolf Maps — Reference & Agent Brief
**Four locations:** Cầu Vàng (Bà Nà Hills), Vịnh Hạ Long, Hang Sơn Đoòng, Phố cổ Hội An  
**Purpose:** Give the coding/3D agent visual references and concrete environment-building instructions.

> **Important gameplay requirement:** This is NOT a static 360° panorama or a small diorama viewed from one fixed spot. Players can rotate the camera 360°, stand up, walk around, and explore the environment. Build a coherent, continuous, walkable 3D level with foreground, midground, and distant scenery. The seated campfire gathering is the current gameplay starting point, not the entire map.

## 0. Existing game art direction to preserve

The current game screenshot shows:
- Stylized low-poly / toy-like 3D characters and environment.
- Warm, readable lighting, simplified shapes, clear silhouettes.
- A third-person / freely rotatable camera with a 360° view.
- A central campfire gathering with players seated around it.
- Players can leave their seats and move around the level.

**Use the supplied in-game screenshot as the primary style and scale reference.** Do not switch to photorealism, a flat illustration, an isometric-only scene, or a static skybox.

### Global environment rules for all four maps

1. **Build real 3D geometry:** terrain, buildings, rocks, trees, bridges, water edges, props and landmarks must exist as scene objects. Do not fake the main environment with a panoramic image, billboard, or skybox.
2. **Make the whole play area explorable:** players must be able to walk around the campfire, approach recognizable landmarks, follow paths, inspect environmental details, and see different compositions as they turn and move.
3. **Design for 360° viewing AND locomotion:** no single “hero camera angle” should be the only attractive view. Provide interesting views in every direction.
4. **Use a layered environment:** readable foreground props; walkable midground spaces; recognizable landmarks; distant terrain and atmospheric depth.
5. **Preserve the existing game scale and systems:** player height, camera behavior, movement speed, collision, navigation, interaction, lighting conventions and multiplayer synchronization must remain compatible.
6. **Keep gameplay legible:** do not put tall vegetation, dense props, buildings, rocks or effects directly in front of players or the central gathering area. Maintain clear sightlines around the campfire and between players.
7. **Create a practical walkable layout:** paths, ramps, bridges, stairs and terrain transitions must have sensible slopes and collision. Avoid decorative cliffs that look walkable but are not.
8. **Water must be handled as a gameplay boundary or traversable surface intentionally:** define clear shorelines, docks, bridges and collision. Do not let players walk through water unless the existing game supports swimming.
9. **Use stylized realism:** simplify detail to match the current game, but preserve the real location’s recognizable silhouettes, colors, materials and spatial character.
10. **Do not invent unrelated fantasy architecture.** Use the references to identify what belongs to each place. The agent may simplify for gameplay, but should not replace defining landmarks with generic assets.

### Suggested level composition

- Keep the existing campfire / meeting circle as the gameplay anchor, unless the current map system requires another anchor.
- Place the signature landmark in a clearly visible direction, but not necessarily directly behind every player.
- Add at least 2–3 walkable routes or loops around the play area so players can explore and see the scene from different angles.
- Include accessible viewpoints, small side areas, and environmental props that reward walking.
- Use natural boundaries (cliffs, sea, dense forest, cave walls, rivers, architecture) while making the playable boundary visually understandable.
- Provide day/night or lighting variants only if the existing game supports them; prioritize a polished base version first.

---

# 1. CẦU VÀNG — BÀ NÀ HILLS, ĐÀ NẴNG

## Visual references

### A. Iconic wide view — bridge, giant hands, mountain forest and clouds
![Cầu Vàng above the clouds, held by giant stone hands](https://image.kkday.com/v2/image/get/s1.kkday.com/product_185270/20240727072948_hj5X8/jpg)

**Use for:** overall silhouette, bridge curve, two monumental hands, forested mountain slopes, cloud sea and distant mountain layers.

Source page: [KKday — Golden Bridge at Ba Na Hills](https://www.kkday.com/ja/product/185270)  
Additional high-resolution reference: [Wikimedia Commons — Golden Bridge above the clouds](https://commons.wikimedia.org/wiki/File:Golden_Bridge_above_the_clouds_Ba_Na_Hills_Da_Nang_Vietnam.jpg)

### B. Walkable surroundings — bridge, paths, gardens and forest canopy
![Aerial oblique view of Golden Bridge and surrounding garden paths](https://cdn-imgix.headout.com/media/images/4a1818fbb779c6b2371168fc0d92a28e-18938---Da-Nang---Sun-World-Ba-Na-Hills-Tickets--Non-Vietnamese-Residents---13.jpg?auto=compress%2Cformat&crop=faces&fit=min&h=813.75&w=1302)

**Use for:** how the bridge relates to nearby paths, landscaped garden areas, forest and built structures. Do not reproduce the exact resort layout if it conflicts with gameplay.

Source page: [Headout — Sun World Ba Na Hills](https://www.headout.com/sun-world-ba-na-hills-tickets/sun-world-ba-na-hills-ticket-optional-lunch-transfers-e-18938/)

### C. Ground-level scale and underside view
![Golden Bridge giant stone hand from below](https://travel.watch.impress.co.jp/img/trw/list/2036/948/006.jpg)

**Use for:** player-height perspective, stone hand scale, plants and pathways below the bridge, underside supports.

Source page: [Travel Watch — Ba Na Hills Golden Bridge](https://travel.watch.impress.co.jp/docs/news/tabirepo/2036948.html)

## Environment brief

Build a walkable mountain-top garden environment inspired by the Golden Bridge area.

**Must-have landmark and scenery**
- The iconic curved golden pedestrian bridge.
- Two enormous weathered stone hands visibly supporting the bridge.
- Dense green mountain forest, layered ridgelines and deep valleys.
- Moving or layered clouds / mist around the mountain slopes (subtle, not visibility-obscuring).
- Garden terraces, flowering beds, stone paths, railings and planted slopes.
- A distant cable-car line or station can appear as background scenery if performance allows.
- Natural rocks, shrubs, ferns and mountain vegetation.

**Playable-space idea**
- Place the existing campfire gathering on a broad, safe garden terrace or a clearing beside the bridge approach.
- Let players walk along a section of bridge, around the base of one stone hand, through garden paths, and to one or two overlooks.
- Make the bridge and hands visible from multiple positions, including a lower path looking upward and a higher viewpoint looking across the valley.
- Keep the bridge walkable and connected to the level; do not make it a distant inaccessible prop.

**Mood / palette**
- Cool mountain air, rich greens, weathered grey stone, warm gold bridge, soft cloud white.
- Stylized daylight or misty morning; retain clear visibility of players.

---

# 2. VỊNH HẠ LONG — QUẢNG NINH

## Visual references

### A. Signature seascape — limestone karsts rising from emerald water
![Ha Long Bay limestone islands and boats](https://www.lametayel.co.il/limages/1f9361947b35cb3a2b9c91a3e4f4e824.jpg?size=1920x560)

**Use for:** the overall bay silhouette, clusters of steep limestone islands, water color, atmospheric depth and boat scale.

Source page: [LaMétaYel — Vietnam / Ha Long Bay](https://www.lametayel.co.il/destinations/vietnam-1665)  
Geographic / heritage reference: [UNESCO — Ha Long Bay – Cat Ba Archipelago](https://whc.unesco.org/en/list/672/)

### B. Floating village — houses, boats and vertical karst cliffs
![Floating village among limestone karsts in Ha Long Bay](https://mediaim.expedia.com/destination/1/aadc31a75b09b36c7c9395876766ef4e.jpg)

**Use for:** floating houses, small boats, wooden piers, water-level composition and how human structures sit beneath the cliffs.

Source page: [Saco Travel — Ha Long Bay](https://en.sacotravel.com/tour-item/hanoi-ha-long-sleeping-5-star-cruise-hanoi)

### C. Wider bay view with islands and boats
![Ha Long Bay panoramic landscape](https://anptravel.com/uploads/slide/img-2181-1.JPG)

**Use for:** multiple island layers, open water, distant horizon and overall scale.

Source page: [ANP Travel](https://anptravel.com/)

## Environment brief

Build an explorable coastal bay level, not a flat ocean plane with distant island cards.

**Must-have landmark and scenery**
- Multiple tall limestone karst islands with varied silhouettes and steep rock faces.
- Dense tropical vegetation on the upper parts of islands, with exposed grey limestone near the water.
- Emerald / blue-green water with restrained reflections and gentle movement.
- Small wooden fishing boats, a few larger traditional boats, floating houses or a small floating-village cluster.
- Narrow wooden piers, mooring posts, rope details, nets, baskets and fishing props.
- At least one accessible limestone island edge, beach / rocky shore, or small cave opening.
- Distant karst layers fading into haze.

**Playable-space idea**
- Put the campfire gathering on a broad, stable rocky islet or a wooden platform / floating-village landing area that makes sense in the world.
- Connect walkable platforms, docks, bridges or natural rock paths into a loop. Players should be able to walk between the gathering area, a small dock, a lookout and a nearby cave / shore.
- Make the water a clear boundary where necessary. If boats are not controllable, keep them as scenery or accessible static props.
- Ensure that rotating the camera reveals different island silhouettes rather than one repeated wall of rocks.

**Mood / palette**
- Emerald water, deep jungle greens, limestone grey, weathered wood, soft humid haze.
- Calm daylight or atmospheric late afternoon. Avoid excessive fog that hides players.

---

# 3. HANG SƠN ĐOÒNG — PHONG NHA, QUẢNG TRỊ

## Visual references

### A. Signature skylight — sunlight entering a giant cave chamber
![Sunbeam and underground jungle in Son Doong Cave](https://oxalisadventure.com/uploads/2024/06/ho-sut-1-vong-khung-long__638545577597788764.jpg)

**Use for:** the enormous scale of the chamber, natural skylight, mossy terraces, reflective water and dramatic light shafts.

Source page: [Oxalis — Son Doong 360-degree experience](https://oxalisadventure.com/son-doong-360-degree-video/)

### B. Underground jungle, pool and campsite for scale
![Son Doong Cave with underground jungle, pool and expedition camp](https://oxalisadventure.com/uploads/2022/11/1500-05__638046385134320306.jpg)

**Use for:** the cave floor as a real explorable environment: uneven rock, water, vegetation, camping-scale props and the relationship between the floor and giant walls.

Source page: [Oxalis — Phong Nha–Ke Bang National Park](https://oxalisadventure.com/phong-nha-ke-bang-national-park/)

### C. Another view of the cave's underground ecosystem
![Son Doong underground campsite and skylight](https://statics.vinpearl.com/Son-Doong-Cave-map-06_1691575888.jpg)

**Use for:** campsite scale, rocky terrain, vegetation patches, cave darkness and light from a large opening.

Source page: [Vinpearl — Son Doong Cave map](https://vinpearl.com/en/son-doong-cave-map)

## Environment brief

Build a huge underground cave chamber with a real walkable floor and a dramatic natural skylight. The key identity is **a jungle ecosystem existing inside a colossal cave**, not simply a dark tunnel.

**Must-have landmark and scenery**
- Very high limestone cave ceiling and immense rock walls.
- One major doline / skylight opening with sunlight reaching the floor.
- Underground jungle patches: trees, ferns, moss, vines and damp vegetation.
- Underground river or clear pool with rocky banks and reflections.
- Large boulders, stalagmites, rock terraces, gravel and sandy areas.
- Subtle mist / humid atmosphere in light beams.
- Optional small expedition camp details (tents, ropes, equipment) only as environmental props; avoid making the scene look like a modern tourist campsite.

**Playable-space idea**
- Put the gathering area on a broad, relatively flat natural rock terrace near—but not directly under—the skylight.
- Create connected paths across rock shelves, a shallow stream crossing / natural stepping stones, a jungle patch and a viewpoint toward the skylight.
- Allow players to walk close to cave walls, around boulders and toward the water's edge.
- The cave must remain spatially continuous: no invisible wall immediately behind the gathering circle. Use cave walls and natural rock barriers as believable outer boundaries.
- Make the skylight visible from several positions and ensure the sunlight direction changes the scene as players move.

**Mood / palette**
- Deep warm limestone browns, dark charcoal cave shadows, rich moss greens, cool turquoise water and a strong natural sunbeam.
- High contrast but keep player characters readable in shadow.

---

# 4. PHỐ CỔ HỘI AN — QUẢNG NAM / ĐÀ NẴNG

## Visual references

### A. Signature riverside view — yellow houses, canal and Japanese Covered Bridge
![Hoi An yellow shophouses, canal and Japanese Covered Bridge](https://statics.vinpearl.com/kien-truc-pho-co-hoi-an-2_1665128843.jpg)

**Use for:** the relationship between the yellow shophouses, canal, stone embankment and Chùa Cầu. This is a key composition for the map.

Source page: [Vinpearl — Architecture of Hoi An Ancient Town](https://vinpearl.com/vi/kien-truc-pho-co-hoi-an-net-dep-doc-dao-luu-giu-tram-nam)

### B. Street-level townscape — shophouse street and lanterns
![Rain-wetted Hoi An street with yellow shophouses and silk lanterns](https://upload.wikimedia.org/wikipedia/commons/0/0e/Hoi_An_-_HoiAn1457.jpg)

**Use for:** pedestrian street proportions, connected building facades, wooden shutters, tiled roofs, lanterns and ground materials.

Source page: [Wikimedia Commons — Hoi An shophouse street](https://commons.wikimedia.org/wiki/File:Hoi_An_-_HoiAn1457.jpg)

### C. Lantern atmosphere
![Traditional lanterns in Hoi An](https://upload.wikimedia.org/wikipedia/commons/0/0e/LANTERNS_OF_HOI_AN_01.jpg)

**Use for:** lantern shapes, hanging height, warm light pools and decorative density. If this direct image URL changes, use the source page below.

Source page: [Wikimedia Commons — Lanterns of Hoi An](https://commons.wikimedia.org/wiki/File:LANTERNS_OF_HOI_AN_01.jpg)

## Environment brief

Build a compact but explorable historic riverside town. The map should feel like a real connected neighborhood, not a single street facade.

**Must-have landmark and scenery**
- Rows of mustard-yellow / ochre shophouses, tightly arranged along narrow pedestrian streets.
- Traditional tiled roofs, wooden doors, shutters, balconies, carved wooden details and weathered plaster.
- The Japanese Covered Bridge (Chùa Cầu) as a recognizable landmark over a canal.
- A canal / river edge with stone embankments, small wooden boats, mooring points and reflections.
- Colorful silk lanterns hanging across streets and outside shopfronts.
- Potted plants, bougainvillea, small courtyards, market stalls and wooden signs.
- A few side alleys and a small riverside open space.

**Playable-space idea**
- Place the campfire gathering in a small open courtyard, riverside square or broad lane that fits the existing game’s gathering layout.
- Create a walkable street loop connecting the square, canal promenade, Chùa Cầu, a lantern-filled alley and a small courtyard / market corner.
- Players must be able to cross the bridge, walk beside the canal and enter selected open courtyards or covered passageways.
- Keep building interiors optional; do not spend effort making every house enterable. Prioritize exterior circulation and convincing street-level views.
- Ensure the town reads correctly from every direction: continuous facades, side streets, rooftops, rear courtyards and the river should prevent the world from feeling like a theater set.

**Mood / palette**
- Warm ochre and faded yellow walls, dark timber, terracotta roof tiles, warm lantern light, muted river green.
- Late afternoon or early evening is ideal. Keep enough ambient light to read player silhouettes.

---

# 5. Master prompt — give this to the coding / 3D agent

You are extending an existing multiplayer 3D Werewolf game. The game already has a stylized low-poly 3D environment, a 360-degree rotatable camera, seated players around a central gathering area, and player locomotion so players can stand up and walk around.

Use this document's reference images and location-specific briefs to build four selectable Vietnamese-themed maps:
1. Golden Bridge / Ba Na Hills
2. Ha Long Bay
3. Son Doong Cave
4. Hoi An Ancient Town

## Non-negotiable interpretation

These are **fully explorable 3D levels**, not 360-degree panoramas, skyboxes, static backdrops, dioramas, or single-view scenes. Players can rotate the camera AND physically walk around the environment. Every visible landmark that appears close enough to approach should be modeled as real geometry and connected sensibly to the playable space.

## Before implementation

1. Inspect the existing codebase, current map/scene architecture, renderer, asset pipeline, player controller, camera, collision, navigation and multiplayer state.
2. Inspect the supplied in-game screenshot and use it as the art-style, scale, camera and readability reference.
3. Identify how existing maps are registered, selected, loaded and unloaded.
4. Do not guess about engine capabilities or project conventions. Mark unknowns as `UNKNOWN` and investigate them before making architectural changes.
5. Propose a concise implementation plan and identify any performance risks before coding.

## Implementation requirements

- Add the four maps through the existing map system. Do not replace or break the current map.
- Reuse the existing character, camera, movement, collision, lighting and interaction systems.
- Use modular environment assets / prefabs and reusable materials where appropriate.
- Build real terrain and geometry with appropriate collision. Avoid a flat plane with image backdrops.
- Make all intended routes walkable, with sensible slopes, stairs, bridges and navigation.
- Ensure players cannot accidentally walk through rocks, buildings, cliffs, cave walls, bridge rails or water boundaries.
- Maintain readable sightlines around the existing player gathering / campfire area.
- Create environmental variety in all directions and at multiple distances.
- Use LOD, instancing, batching, texture reuse or the project's equivalent optimization methods where appropriate.
- Avoid excessive foliage density, overdraw, expensive dynamic lighting and too many unique materials.
- Keep the map's visual identity faithful to the location references while translating them into the current stylized game art direction.
- Do not copy the photographs as textures or billboards.
- Do not add unrelated fantasy props or generic medieval village assets.
- Preserve existing gameplay and multiplayer behavior.

## Required quality checks for EACH map

1. Start at the normal player spawn and rotate the camera through a full 360 degrees: the environment should look coherent in every direction.
2. Stand up and walk a complete loop around the main gathering area.
3. Walk to at least three distinct points of interest.
4. Confirm the signature landmark is visible from more than one position and can be approached where intended.
5. Test all bridges, stairs, ramps, paths, shorelines and cave-floor transitions.
6. Check collision against all major geometry.
7. Verify the camera does not clip badly through nearby objects or terrain.
8. Confirm player characters remain visible against the background.
9. Check that the map still works with the existing game phases, UI, player seating and interactions.
10. Test performance with a full lobby / representative player count if possible.

## Delivery

- Implement one map at a time, starting with the map that best fits the current architecture.
- After each map, report changed files, assets added, scene structure, known limitations and test results.
- Do not claim a map is complete until the walkability and 360-degree checks above have been performed.
- Keep all four maps selectable and independent; loading one map must not leak objects or state into another.

## Final visual target

The result should feel like a stylized, explorable miniature version of each real Vietnamese location. Players should be able to sit around the familiar gathering area, stand up, walk through the world, approach the landmark, and discover new scenery as they move—not merely turn the camera to look at a painted background.

---

# 6. Image and reference usage notes

- The images are **visual research references**, not automatically cleared game assets.
- The agent should study them for composition, architecture, terrain, materials, vegetation, scale and lighting.
- If any source image is to be included in the shipped game, verify its individual license and obtain the required permissions / attribution. A page containing an image does not automatically grant reuse rights.
- For deeper research, use the linked source pages and the following authoritative references:
  - [UNESCO — Ha Long Bay – Cat Ba Archipelago](https://whc.unesco.org/en/list/672/)
  - [UNESCO — Hoi An Ancient Town](https://whc.unesco.org/en/list/948)
  - [Oxalis — Son Doong 360-degree experience](https://oxalisadventure.com/son-doong-360-degree-video/)
  - [Vietnam Tourism — Explore Ba Na Hills](https://vietnam.travel/things-to-do/explore-ba-na-hills/)

**Recommended handoff:** Send this Markdown file together with the current in-game screenshot. Tell the agent that the screenshot is the required visual style reference, while the photos in this document are the real-world environment references.
