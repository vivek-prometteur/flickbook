# FlickBook UI Redesign: Design System and Sprints

**Version:** 2.0 (2026-12-30)\
**Direction:** Premium cinematic. Dark for customers, light for admin and staff.\
**Scope:** Look and usability only. Routes, API behaviour, validation and booking rules stay the same, except where an item is marked **Needs API**.

- **Part A** is the design system: the rules every screen follows.
- **Part B** is the work: feature-wise sprints with items to tick off.

If this file conflicts with `CLAUDE.md` or the project specification, those win.

## Progress

| Sprint | Feature | Items | Status |
|---|---|---|---|
| UI-1 | Foundation: tokens, themes, shared components | 8 | Done |
| UI-2 | Seat selection and hold | 7 | Done |
| UI-3 | Payment and confirmation | 5 | In progress (2 of 5) |
| UI-4 | Home, movie details and showtimes | 6 | Not started |
| UI-5 | My bookings, ticket and refunds | 5 | Not started |
| UI-6 | Sign in, register and account | 3 | Not started |
| UI-7 | Staff scan page | 2 | Not started |
| UI-8 | Admin | 6 | Not started |
| UI-9 | Final check | 5 | Not started |

Status values: Not started, In progress, Done.

## Decisions

| ID | Decision | Status |
|---|---|---|
| UD1 | Customer pages are dark; admin and staff pages are light | Approved 2026-12-30 |
| UD2 | No theme switch at launch; tokens stay semantic so one can be added later | Approved 2026-12-30 (follows from UD1) |
| UD3 | Show the exact convenience fee before payment. Needs one read-only API field (UI-2-06) | Approved 2026-12-30 |
| UD4 | Add two packages: `@fontsource-variable/manrope` (self-hosted font) and `lucide-react` (icons, already named in `components.json`) | Approved 2026-12-30 |

---

# Part A: Design system

## A1. Principles

1. **Content first.** Posters, titles, showtimes and seats get the attention.
2. **One clear primary action** per screen. Only that action is a solid gold button.
3. **Clarity over decoration**, above all in seats, prices and payment.
4. **Mobile is designed, not shrunk.**
5. **Never colour alone.** Every state also has text, an icon or a pattern.
6. **The server decides.** The UI never shows a seat, payment or booking as successful before the server says so.

## A2. Themes

| Area | Routes | Theme |
|---|---|---|
| Customer | `/`, `/movies/*`, `/shows/*`, `/payments/*`, `/bookings/*` | Dark |
| Sign in and account | `/login`, `/register`, `/account` | Dark |
| Staff | `/scan` | Light |
| Admin | `/admin/*` | Light |
| Not found and error pages | any other | Dark |

- The theme follows the **page**, not the user's role. An admin looking at a movie page sees dark.
- Use the existing `.dark` class, placed on `<html>`. Dialogs and menus render outside the page layout, so a class on the layout would miss them.
- Set the class before the first render, then again on each route change. Set `color-scheme` to match, so native selects, date pickers and scrollbars follow.

## A3. Colour tokens

Use the shadcn names already in `frontend/src/styles/index.css`; do not add a second set. In shadcn, `accent` means the **quiet hover background**. Gold is `primary`.

| Token | Dark | Light | Use |
|---|---|---|---|
| `--background` | `#101114` | `#F5F3EF` | Page |
| `--foreground` | `#F5F3EF` | `#202126` | Main text |
| `--card` | `#1B1E24` | `#FFFFFF` | Cards, panels, header |
| `--card-foreground` | `#F5F3EF` | `#202126` | Text on cards |
| `--popover` | `#232730` | `#FFFFFF` | Menus, dialogs, toasts |
| `--popover-foreground` | `#F5F3EF` | `#202126` | Text on popovers |
| `--primary` | `#D6AD67` | `#7F5B2A` | Main action, selected state |
| `--brand-on-light` (new) | `#7F5B2A` | `#7F5B2A` | Gold that is readable on white: Razorpay window |
| `--primary-hover` (new) | `#E4BF7D` | `#6E4D23` | Hover on primary |
| `--primary-foreground` | `#17130D` | `#FFFFFF` | Text on primary |
| `--primary-soft` (new) | `#342B1F` | `#F2E8D8` | Subtle gold background |
| `--secondary` | `#232730` | `#F0EEE9` | Secondary buttons |
| `--secondary-foreground` | `#F5F3EF` | `#202126` | Text on secondary |
| `--muted` | `#232730` | `#F0EEE9` | Quiet areas, skeletons |
| `--muted-foreground` | `#9AA0AC` | `#62666F` | Supporting text |
| `--accent` | `#292E38` | `#EAE7E0` | Hover background, not gold |
| `--accent-foreground` | `#F5F3EF` | `#202126` | Text on hover background |
| `--border` | `#303540` | `#E2DED5` | Decorative lines only |
| `--input` | `#7A8394` | `#857E72` | Edges of inputs, seats and outline buttons |
| `--ring` | `#D6AD67` | `#7F5B2A` | Keyboard focus |
| `--success` (new) | `#55B889` | `#1F6E4C` | Confirmed, refunded, admit |
| `--warning` (new) | `#E5B45C` | `#875612` | Waiting, time running out |
| `--destructive` | `#E67C7F` | `#B33E45` | Errors, destructive actions |
| `--destructive-foreground` (new) | `#17130D` | `#FFFFFF` | Text on destructive |
| `--info` (new) | `#79A9D8` | `#30628F` | Neutral notices |

Rules:

- No hex values or Tailwind palette classes (`bg-green-700`, `bg-white`) in components. The only exception is the white box behind the ticket QR code.
- Text needs a contrast of at least 4.5:1. Control edges, icons and focus rings need 3:1.
- `--border` is too faint to mark a control. Anything clickable or typed into uses `--input`.
- In the dark theme gold and warning look almost the same (1.10:1). A warning always carries an icon and words, and is never used on the seat map.
- Gold is for the main action, the current selection and focus. Not for headings, icons or borders in general.

## A4. Seat states

| State | Look | Extra cue |
|---|---|---|
| Available | `--card` fill, `--input` outline, normal text | Pointer cursor |
| Selected | Solid `--primary` | Check mark |
| Your hold | `#3B78BD` fill, white text (`--seat-mine`) | Lock icon |
| Held by others | `#292E38` fill, `#B4B7C0` text (`--seat-held`) | Diagonal stripes |
| Booked | `#15171C` fill, `#9AA0AC` text (`--seat-booked`) | Crossed out |

- Disabled seats stay as gaps, as today.
- **Category:** Standard has no mark, Premium one line along the bottom edge, Recliner two. Shown in the legend with the price.
- **Size:** 44px on touch screens, 32px with a mouse. The map scrolls sideways inside its own box when it does not fit; row letters stay visible.
- Keep the current keyboard control and spoken names from `ShowSeatMap.jsx` unchanged.

## A5. Typography

One family: **Manrope**, self-hosted, falling back to `ui-sans-serif, system-ui, sans-serif`.

| Use | Desktop | Mobile | Weight |
|---|---|---|---|
| Movie title on its page | 36px | 30px | 700 |
| Page title | 30px | 24px | 700 |
| Section heading | 20px | 18px | 600 |
| Body | 16px | 16px | 400 |
| Supporting text | 14px | 14px | 400 |
| Labels and metadata | 12px | 12px | 500 |

- Inputs stay at 16px on mobile, otherwise iOS zooms in.
- Admin tables may use 14px body text.
- Use `tabular-nums` for prices, times, seat numbers and the countdown.
- Sentence case everywhere. No thin weights on dark.

## A6. Layout, shape and depth

- **Spacing:** Tailwind's scale, preferring 8px steps. No separate spacing tokens.
- **Width:** customer pages up to 1152px (`max-w-6xl`, as today); admin up to 1440px. Side padding 16px on mobile, 24px from tablet.
- **Radius:** keep the current scale. Buttons and inputs `rounded-md`, cards `rounded-lg`, dialogs `rounded-xl`, chips `rounded-full`.
- **Depth:** surface colour first, then a border. Shadows only on popovers and dialogs.
- No glass panels, glows, gradient text or gradient borders. The only gradient is the shade over a movie backdrop.

## A7. Components

| Component | Rules |
|---|---|
| Button | Primary (gold), secondary, outline, ghost, destructive. Default 40px high, 44px on touch. Loading text stays inside the button |
| Input and select | Visible label always. Error directly below the field, linked with `aria-describedby` |
| Status badge | Tones good, waiting, bad, neutral; always in words |
| Dialog | For destructive confirmation only. Focus goes in, Escape closes, focus returns |
| Toast | Only for small, non-critical news. Never the only place for an error or a payment result |
| Skeleton | For poster grids, showtimes and the seat map. Same size as the real content |
| Empty state | One sentence and one useful action |

Every interactive element has default, hover, focus, pressed, disabled and, where it applies, selected and loading states. Focus is a solid 2px `--ring` with a 2px gap, so it also shows on gold.

**Motion:** 120 to 180ms for controls, up to 250ms for dialogs; opacity and transform only. Respect `prefers-reduced-motion`. No entrance animations on cards.

**Icons:** Lucide only, 16, 20 or 24px. Icon-only buttons need an accessible name.

## A8. Images

The movie data has **one poster URL and no backdrop**.

- Posters are always 2:3, lazy loaded, with the existing title fallback.
- On the movie page, a blurred and darkened copy of the poster is the backdrop. It is decoration, so `alt=""`. With no poster, use a plain `--card` area.

## A9. Not in this redesign

These need data or features that do not exist, so do not design placeholders for them:

- Genre, cast, trailer, ratings, format (3D, IMAX), landscape backdrops
- Coupons and discounts (out of scope for v1)
- Accessible-seat category, theatre photos, maps
- Theme switch (UD2)

## A10. Code rules

- Keep the `frontend/src/features/<feature>/` structure. Shared parts go in `components/ui`, `components/common` or `components/layout`.
- JavaScript only. Add shadcn components one at a time, when an item needs them.
- Change markup and classes, not hooks, API calls or query keys.
- Keep visible labels, headings and accessible names. The Playwright tests find elements by them (for example `Hold seats`, `· Available`, `Held for you`). If a text must change, update its test in the same item.

---

# Part B: Sprints

## How to work

1. One item at a time, in order. Explain it, then wait for the owner's OK before the next.
2. Tick the item here when it is finished, and update the progress table.
3. When a sprint is done, add one line to `PROGRESS.md`.
4. New ideas become new items. They do not grow the current one.

**An item is done when:**

- It uses tokens only and follows Part A.
- It works at 360px, 768px and 1280px wide.
- Loading, empty and error states look right, not only the success state.
- It works by keyboard, with visible focus.
- Lint and build pass.

**A sprint is done when** the existing Playwright suite also passes and the owner has looked at the screens.

## UI-1: Foundation

**Goal:** both themes work, and shared components look right before any page is redesigned.

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [x] | UI-1-01 | Colour tokens for both themes (A3, A4) | `styles/index.css` | All tokens exist; ghost and outline hover is grey, not gold |
| [x] | UI-1-02 | Theme by route (A2) | `index.html`, `main.jsx`, `AppLayout.jsx` | Moving between `/` and `/admin` switches theme; customer pages never flash white |
| [x] | UI-1-03 | Manrope and type scale (UD4) | `styles/index.css`, `package.json` | Font loads from our own server |
| [x] | UI-1-04 | Button, input, label, select and textarea; Lucide icons (UD4) | `components/ui/*`, `SelectField.jsx`, `TextareaField.jsx`, `FormField.jsx` | All states from A7 in both themes; destructive text readable in both |
| [x] | UI-1-05 | Status badge on tokens | `StatusBadge.jsx` | Four tones readable in both themes |
| [x] | UI-1-06 | Skeleton, loading, error and empty states | `QueryState.jsx`, new `ui/skeleton.jsx` | Used the same way everywhere |
| [x] | UI-1-07 | Dialog | new `ui/dialog.jsx` | Focus and Escape behave as in A7 |
| [x] | UI-1-08 | Header, navigation, footer, skip link | `AppLayout.jsx` | Usable at 360px for customer, staff and admin; skip link readable on dark |

## UI-2: Seat selection and hold

**Goal:** the hardest screen first. It proves the palette.

**Page:** `/shows/:showId`

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [x] | UI-2-01 | Show header: movie, theatre, date, time, booking closed or cancelled notice | `ShowPage.jsx` | Date and time are clear at a glance |
| [x] | UI-2-02 | Seat states and legend (A4) | `ShowSeatMap.jsx` | All five states can be told apart in greyscale |
| [x] | UI-2-03 | Seat size, sideways scroll, fixed row letters, screen graphic | `ShowSeatMap.jsx` | 44px seats on touch; the page itself never scrolls sideways |
| [x] | UI-2-04 | Category marks and prices | `ShowSeatMap.jsx` | Price of any seat can be found without hovering |
| [x] | UI-2-05 | Booking summary: beside the map on desktop, fixed to the bottom on mobile | `ReservationPanel.jsx`, `ShowPage.jsx` | Seats, total and main button always visible; the bar covers no seats at the end of the scroll |
| [x] | UI-2-06 | Exact fee and full total before payment. **Needs API** (UD3) | `ReservationPanel.jsx`, shows or reservations API, `docs/design/openapi.yaml` | Fee comes from the server, never written into the frontend |
| [x] | UI-2-07 | Hold states: countdown, last minute, expired, seat just taken, signed out | `ReservationPanel.jsx` | Last minute uses icon and words as well as colour; screen reader announcements unchanged |

Seats change live through the socket. When one changes, update it in place without moving the page or losing keyboard focus.

## UI-3: Payment and confirmation

**Goal:** the customer always knows whether they have paid and whether they have seats.

**Page:** `/payments/:paymentId`

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [x] | UI-3-01 | Pay section: button states, window closed, checkout failed to load | `PaymentSection.jsx` | No double click possible; every error says what to do next |
| [x] | UI-3-02 | Razorpay window in brand colours | `razorpayCheckout.js` | Colour and name match; payment logic untouched |
| [ ] | UI-3-03 | Pending: calm progress, and the "taking longer" message | `PaymentResultPage.jsx` | Never looks like success or failure |
| [ ] | UI-3-04 | Confirmed: success header, ticket first, then summary | `PaymentResultPage.jsx`, `BookingSummary.jsx` | Reference, seats and QR code visible without searching |
| [ ] | UI-3-05 | Failed, seats lost with refund, and cancelled | `PaymentResultPage.jsx`, `BookingRefund.jsx` | Each says what happened to the money and the seats |

## UI-4: Home, movie details and showtimes

**Goal:** find a film and a time quickly.

**Pages:** `/`, `/movies/:movieId`

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [ ] | UI-4-01 | City picker, search and filters | `HomePage.jsx`, `CityPicker.jsx` | Chosen city always visible; filters stay in the URL |
| [ ] | UI-4-02 | Now showing and Coming soon as tabs in place of the status list | `HomePage.jsx` | Same `?status=` values, so old links work |
| [ ] | UI-4-03 | Movie card and poster | `MovieCard.jsx`, `MoviePoster.jsx` | Title, certificate and language only; long titles do not break the grid |
| [ ] | UI-4-04 | Grid, skeleton, no results, pagination | `HomePage.jsx`, `Pagination.jsx` | 2 columns at 360px; no jump when loading ends |
| [ ] | UI-4-05 | Movie header with blurred poster backdrop (A8) | `MovieDetailPage.jsx` | Text stays readable on a very bright poster and with no poster |
| [ ] | UI-4-06 | Date strip and showtime buttons by theatre | `Showtimes.jsx` | 44px targets on touch; prices visible without hovering; "pick a city" is a clear step |

Do not show "Sold out" or "Filling fast" unless the API returns it.

## UI-5: My bookings, ticket and refunds

**Goal:** at the theatre door, the ticket opens in two taps.

**Pages:** `/bookings`, `/bookings/:bookingId`

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [ ] | UI-5-01 | Booking list as cards | `BookingsPage.jsx`, `BookingBadges.jsx` | Film, date, seats and status readable at a glance |
| [ ] | UI-5-02 | Ticket design | `Ticket.jsx` | QR is black on a **white** box with its margin, and scans from a phone; the used state is obvious |
| [ ] | UI-5-03 | Booking details and price breakdown | `BookingDetailPage.jsx`, `BookingSummary.jsx` | Amounts line up; total stands out |
| [ ] | UI-5-04 | Cancel booking in a dialog | `CancelBooking.jsx` | Refund amount and kept fee shown before confirming |
| [ ] | UI-5-05 | Refund timeline | `RefundTimeline.jsx`, `BookingRefund.jsx` | Current step clear; delayed does not look failed |

## UI-6: Sign in, register and account

**Pages:** `/login`, `/register`, `/account`

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [ ] | UI-6-01 | Sign in and register | `LoginPage.jsx`, `RegisterPage.jsx` | Errors sit by their field; password managers still work; return to the chosen show still works |
| [ ] | UI-6-02 | Account page and delete account | `AccountPage.jsx`, `DeleteAccount.jsx` | Delete is separate from everyday actions, and its warning is kept |
| [ ] | UI-6-03 | Not found, forbidden and error pages | `NotFoundPage.jsx`, `ForbiddenPage.jsx`, `RouteErrorPage.jsx` | Each offers a way back |

## UI-7: Staff scan page

**Goal:** the result is readable at arm's length in a dark lobby.

**Page:** `/scan` (light)

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [ ] | UI-7-01 | Large result: Admit with number of seats, or Do not admit with the reason | `ScanPage.jsx` | Told apart by icon and words without colour; date and time of the show prominent |
| [ ] | UI-7-02 | Code field and checking state | `ScanPage.jsx` | Field gets focus back after every scan, as today |

## UI-8: Admin

**Goal:** compact, plain and quick. Light theme, little gold.

| Done | ID | Item | Main files | Accept when |
|---|---|---|---|---|
| [ ] | UI-8-01 | Admin layout: side navigation, a menu on mobile | new admin layout, `router.jsx`, `AdminHomePage.jsx` | Current section marked; all URLs unchanged |
| [ ] | UI-8-02 | Shared table, filter bar and form layout | `features/admin/components/*`, `SearchForm.jsx`, `PaymentsTable.jsx` | Wide tables scroll in their own box; numbers right-aligned |
| [ ] | UI-8-03 | Movies, cities and theatres | `features/admin/movies/*`, `locations/*` | Archive and unarchive use the dialog too, not browser pop-ups (delete does since UI-1-07) |
| [ ] | UI-8-04 | Screens, layout builder and shows | `features/admin/screens/*`, `shows/*` | Seat categories marked as in A4; cancelling a show clearly states its effect |
| [ ] | UI-8-05 | Bookings, payments, reconciliation, audit log | `features/admin/support/*` | Money actions always ask for a reason, as today |
| [ ] | UI-8-06 | Failed jobs and monitoring | `features/admin/jobs/*`, `monitoring/*` | Problems stand out from normal values |

## UI-9: Final check

| Done | ID | Item | Accept when |
|---|---|---|---|
| [ ] | UI-9-01 | Leftover colours | No hex values or palette classes in components, except the QR box |
| [ ] | UI-9-02 | Accessibility: keyboard, screen reader, contrast, 200% zoom, reduced motion | Whole booking can be done by keyboard; WCAG 2.2 AA problems fixed |
| [ ] | UI-9-03 | Real devices: Android Chrome, iPhone Safari, desktop browsers | Book, pay in test mode and show the ticket on each |
| [ ] | UI-9-04 | Difficult content: long names, no poster, 10 seats, large screen, slow network | Nothing overlaps or jumps |
| [ ] | UI-9-05 | Full Playwright run and "Minimal UI until the full redesign" comments removed | All green; no such comments left |
