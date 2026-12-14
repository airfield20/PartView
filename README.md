<p align="center">
  <img src="site-src/assets/icon.svg" width="64" alt="Portable Parts logo">
</p>

<h1 align="center">Portable Parts</h1>

<p align="center"><b>Model, prints, callouts. One file, any browser.</b></p>

<p align="center">
  Pack the STEP model, its prints and your callouts into one Portable Part.<br>
  It opens in any browser, on any computer or on a phone at the machine,<br>
  so your machinist sees exactly what you mean.
</p>

<p align="center">
  <a href="https://airfield20.github.io/PortableParts/PortableParts.ppart.html"><b>Make a Portable Part</b></a>
  &nbsp;·&nbsp;
  <a href="https://airfield20.github.io/PortableParts/#demo">Open a real one</a>
  &nbsp;·&nbsp;
  <a href="https://airfield20.github.io/PortableParts/">Home page</a>
</p>

<p align="center">
  Free forever &nbsp;◇&nbsp; Open file format &nbsp;◇&nbsp; No account, nothing to install &nbsp;◇&nbsp; Works on phones and tablets &nbsp;◇&nbsp; Your files stay in your browser
</p>

![A Portable Part: a machined housing with three callouts, next to its PDF drawing with the same callouts pinned on it](site-src/assets/author-view.jpg)

## One file replaces the STEP and the prints

Sending a part used to mean a STEP file, a PDF print, maybe a DXF, and an email explaining which dimension matters. Your machinist opened each one in a different program and matched them up by eye. A Portable Part carries the model and every print together, linked by your callouts.

- **Everything travels together.** The STEP, its PDF, DXF and scanned prints, and your callouts travel as one link or one file. The print always arrives with the model it belongs to.
- **Callouts link the print to the part.** Pin a callout on the 3D model and on the print. Tap the pin on the print and the model turns to show that feature the way you saw it. Tap a callout made on a print and it opens on its page, zoomed in.
- **Measure on either one.** Drawings made from the model measure with the model's exact values. DXF prints measure straight off their lines. Split view keeps both on screen.

## Measure it the way you'll machine it

Exact geometry from the STEP file, with no mesh approximation. Tap a hole, an edge or two faces and read the number.

<img src="site-src/assets/phone-legs.jpg" width="300" align="right" alt="A Portable Part on a phone, measured from a sharp corner, with X, Y and Z distances in red, green and blue">

- **Corners where you program them.** Tap a radius and the viewer finds the sharp corner where its two lines meet, the point your CAM starts from. It stays on the part, so you can measure from it.
- **Point to point** with separate ΔX, ΔY and ΔZ legs.
- **Holes, patterns, fillets, angles** and face-to-face distances.
- **Readings from the zero you set**, in mm or inches.
- **Built for the shop floor:** works with a finger, a mouse or an S Pen.

<br clear="right">

## Cut it open

Slice along X, Y or Z, parallel to a face, or straight through a hole's axis. Drag the cut and measure what it shows.

![A machined housing cut open across its ribs and side holes, cut faces hatched](site-src/assets/section.jpg)

## Prints beside the part

Open PDF, DXF and scanned prints next to the model, or make a drawing from the model in one step. Callouts can sit on both.

- Split view: model and print side by side
- Measure straight off DXF prints
- Save the 3D view or a drawing as PNG or PDF

![A drawing sheet with four views of a robot arm link, made from the 3D model](site-src/assets/drawing.jpg)

## Make one in three steps

1. **Drop in your STEP and prints.** They open right in your browser. Nothing is uploaded anywhere.
2. **Point out what matters.** Add callouts for the bore tolerance, the edge break, the hole that's easy to miss. Set the zero your machinist will use.
3. **Send it anywhere.** Small parts fit inside a link for Teams, Slack or email. Bigger ones become a single `.ppart.html` file that opens anywhere, even offline.

## The Portable Part Format (PPF)

What PDF did for documents, PPF does for parts. Every Portable Part is a PPF: one open, self-contained file that carries the whole part and opens anywhere.

- **It opens itself.** A `.ppart.html` file holds the viewer and the part together. Any browser opens it, so nobody needs a CAD seat, a plugin or an account.
- **Everything inside.** The exact STEP model, every print, your callouts and pins, the zero point and the view you chose, packed and compressed in one file.
- **Open, and yours.** The format is open for anyone to read, write and build on. The file is the part: it stays wherever you put it, with no service in between.

Read the [PPF spec](docs/ppf-spec.md).

## Portable Parts Cloud (coming soon)

[Portable Parts Cloud](https://cloud.portable.parts/) keeps every Portable Part in one place and shares it with a short link. Public parts open for anyone you send the link to and stay out of search engines. Private parts open only for you, and a password encrypts a part on your device before it's stored. Come back any time to update a part; the link you sent stays the same. The viewer and the format stay free forever.

## Show parts on your own website

Put a Portable Part next to your STEP file and prints on any static host, then link to it from a blog post or a parts page.

```
your-site/parts/flange/
  flange.ppart.html   ← link here
  flange.step
  prints/
    flange-rev-b.pdf
```

To show the viewer right inside a blog post, use **Share → Embed in a web page** and paste the code it copies. Visitors can measure the part in the page or open it full screen.

Update the STEP or a print on your server and every visitor sees the new version, with no new file to send. If a file changes, callouts on it are held back until you check them.

## Supported files

| | |
| --- | --- |
| 3D models | STEP (AP203, AP214, AP242) |
| Prints | PDF, DXF, JPEG, PNG and other images |
| Saves as | Portable Part Format (PPF): a link, or one `.ppart.html` file |

The whole app is a single HTML file: download it once and it works without an internet connection.

## License

Portable Parts is free and open source under the [Apache License 2.0](LICENSE). Anyone can use, change and share it, including for commercial work. It comes with no warranty, and the authors aren't liable for what happens as a result of using it (sections 7 and 8 of the licence). The name and logo aren't covered by the licence. Bundled libraries keep their own licences: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<sub>Parts in the pictures: housing and drawing from the NIST PMI test models (FTC 10); robot arm link from the Seeed reBot DevArm (CERN-OHL-W-2.0).</sub>
