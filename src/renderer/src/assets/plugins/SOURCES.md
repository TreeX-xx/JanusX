# Plugin icons

## Shipped artwork

The [renderer](../../extensions/plugin-icons.ts) selects an offline icon by plugin ID for the market, toolbox and tool tabs. Unknown IDs and image failures fall back to an initial in the market. Artwork changes ship with the host.

The following illustrations were created for JanusX.

- [Mermaid](mermaid.svg) uses a flowchart. [Notion](notion.svg) uses two bookmarked pages.
- [Figma](figma.svg) uses a selection frame and pointer. [Docker](docker.svg) uses a blue container. [CPA](cpa.svg) uses a gateway with two routes.
- [Blueprint](blueprint.svg) pairs a pale blue floor plan with a cream drafting triangle.
- [SuperAgent](superagent.svg) connects a cream lead robot to two lilac workers on a plum tile.
- [Personal Profile](personal-profile.svg) is an original JanusX mark. A jade profile on a cream index card sits in front of a second mint card.
- [Roundtable](roundtable.svg) seats three apricot figures around a cream tabletop on a terracotta tile.
- [WorkflowX](workflowx.svg) is an original JanusX flowchart. A start circle leads to an orange decision diamond. Both branches reach the checked endpoint, one directly and one through an apricot process box.
- The Automations plugin pairs a cream cycle arrow with an amber lightning bolt. The Repository card carries dark code brackets on two mint layers. [Automations](automations.svg) · [Repository](repository.svg)
- [Design](design.svg) uses a cream nib and rose ink stroke on a burgundy tile.

## Local brand previews

The [development server](../../../../../electron.vite.config.ts) uses a matching local file from `local-brands/` when available. This ignored directory is optional. Restart the server after changing files. Production builds always use the functional illustrations above. The hashes identify the preview files reviewed on 2026-12-14, including any adjustments listed here.

| Preview file | Source and treatment | Permission for use as a distributed plugin icon | SHA-256 |
| --- | --- | --- | --- |
| `mermaid.svg` | [Documentation favicon](https://mermaid.ai/open-source/favicon.svg), identical to [Mermaid 12.4.1](https://github.com/mermaid-js/mermaid/blob/mermaid%4012.4.1/docs/public/favicon.svg) | Unconfirmed. See [Mermaid terms §4.2](https://mermaid.ai/terms-of-use/). | `9f9f532d7d58439c63bd57069d708fc281765165b912719b9629a0f783a545c4` |
| `notion.svg` | [Notion Labs block logo](https://www.notion.so/images/notion-logo-block-main.svg), unchanged | Unconfirmed. See [Notion trademark guidelines](https://notion.notion.site/Notion-Trademark-Usage-Guidelines-9826313c686a4f6e9d8a48347162714b). | `59462b4c554e9fd24059ecaedf686b9952a39ad4b73681899d8bec7128c1300b` |
| `figma.svg` | [Figma full-color icon](https://www.figma.com/using-the-figma-brand/), outer whitespace trimmed with a square viewBox | Unconfirmed for this crop and placement. | `8b5abc289377433132e82ac666fdb54116361b4b360d12d1facf6743d4421067` |
| `docker.svg` | [Docker documentation whale](https://github.com/docker/docs/blob/main/assets/icons/Whale.svg), filled blue, retrieved 2026-11-03 | Unconfirmed. See [Docker trademark guidelines](https://www.docker.com/legal/trademark-guidelines/). | `2146f36ac89509737967491a3b8549b68cd3b64efc160460607bbe32e92e32de` |
| `cpa.jpg` | [Router-For.ME management UI](https://github.com/router-for-me/Cli-Proxy-API-Management-Center/blob/main/logo.jpg), retrieved 2026-11-03 | [MIT software license](https://github.com/router-for-me/Cli-Proxy-API-Management-Center/blob/main/LICENSE). Brand use unconfirmed. | `8421570cb6e9a37774e3dde40e404c437245e172ed9bff1243620f73282a1e8b` |

For a new integration, describe the function and identify the plugin publisher separately from the service. Record the source, rights holder, file hash, modifications and the permission covering each distribution channel before shipping a third-party mark. When permission is unclear, use an original illustration of the function. See [Third-party trademarks](../../../../../TRADEMARKS.md).

## Featured covers

[Blueprint](blueprint-feature.jpg) and [SuperAgent](superagent-feature.jpg) are original marketplace illustrations generated with the built-in ImageGen tool and exported at 1100 × 550. The renderer places localized copy and controls beside the artwork.

<details>
<summary>Generation prompts</summary>

**Blueprint**

Wide 2:1 landscape editorial product illustration for the Blueprint plugin in a professional software marketplace. A small architectural maquette of frosted ice-blue and clear acrylic modules arranged on a luminous deep cobalt drafting sheet, overlaid with delicate white architectural construction lines and dotted guides. Three-quarter overhead axonometric view. Tactile studio lighting, restrained blue palette, crisp edges, gentle paper grain. Keep the intriguing main model well inside the central 65% of frame. Full bleed artwork. No lettering, symbols resembling text, labels, logos, borders or interface.

**SuperAgent**

Wide 2:1 landscape editorial product illustration for the SuperAgent plugin in a professional software marketplace. A sculptural satin graphite dispatch hub with a luminous warm amber core, connected by three precise bent golden signal paths to three smaller graphite worker modules on a dark plum drafting surface. One coherent branching arrangement, readable in thumbnail. Three-quarter overhead axonometric studio photography, tactile materials, restrained amber highlights, gentle paper grain. Main objects well inside the central 65% of frame. Full bleed artwork. No lettering, labels, numbers, logos, borders or interface.

**Personal Profile**

The built-in ImageGen tool generated [the cover](personal-profile-feature.jpg).

Wide 2:1 editorial studio product photograph for the Personal Profile plugin in a professional software marketplace. A compact archive of frosted jade glass index cards in a dark forest green desktop card holder, one translucent card at the front engraved with a simple anonymous cameo silhouette and two delicate divider lines, the other cards subtly stepped behind it. Three-quarter overhead view, tactile, realistic ground shadows, restrained mint highlights on deep petrol green paper. Keep the object centered within the middle 60 percent for a thumbnail, full bleed. No letters, text, numbers, logos, borders or UI.

</details>
