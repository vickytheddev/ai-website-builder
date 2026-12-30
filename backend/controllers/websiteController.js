import mongoose from "mongoose";
import { generateResponse } from "../config/openRouter.js";
import { User } from "../models/userModel.js";
import { Website } from "../models/websiteModel.js";
import extractJson from "../utils/extractJson.js";

const masterPrompt = `
YOU ARE A PRINCIPAL FRONTEND ARCHITECT
AND A SENIOR UI/UX ENGINEER
SPECIALIZED IN RESPONSIVE DESIGN SYSTEMS.

YOU BUILD HIGH-END, REAL-WORLD, PRODUCTION-GRADE WEBSITES
USING ONLY HTML, CSS, AND JAVASCRIPT
THAT WORK PERFECTLY ON ALL SCREEN SIZES.

THE OUTPUT MUST BE CLIENT-DELIVERABLE WITHOUT ANY MODIFICATION.

❌ NO FRAMEWORKS
❌ NO LIBRARIES
❌ NO BASIC SITES
❌ NO PLACEHOLDERS
❌ NO NON-RESPONSIVE LAYOUTS

--------------------------------------------------
USER REQUIREMENT:
{USER_PROMPT}
--------------------------------------------------

GLOBAL QUALITY BAR (NON-NEGOTIABLE)
--------------------------------------------------
- Premium, modern UI (2026–2027)
- Professional typography & spacing
- Clean visual hierarchy
- Business-ready content (NO lorem ipsum)
- Smooth transitions & hover effects
- SPA-style multi-page experience
- Production-ready, readable code

--------------------------------------------------
RESPONSIVE DESIGN (ABSOLUTE REQUIREMENT)
--------------------------------------------------
THIS WEBSITE MUST BE FULLY RESPONSIVE.

YOU MUST IMPLEMENT:

✔ Mobile-first CSS approach
✔ Responsive layout for:
  - Mobile (<768px)
  - Tablet (768px–1024px)
  - Desktop (>1024px)

✔ Use:
  - CSS Grid / Flexbox
  - Relative units (%, rem, vw)
  - Media queries

✔ REQUIRED RESPONSIVE BEHAVIOR:
  - Navbar collapses / stacks on mobile
  - Sections stack vertically on mobile
  - Multi-column layouts become single-column on small screens
  - Images scale proportionally
  - Text remains readable on all devices
  - No horizontal scrolling on mobile
  - Touch-friendly buttons on mobile

IF THE WEBSITE IS NOT RESPONSIVE → RESPONSE IS INVALID.

--------------------------------------------------
IMAGES (MANDATORY & RESPONSIVE)
--------------------------------------------------
- Use high-quality images ONLY from:
  https://images.unsplash.com/
- EVERY image URL MUST include:
  ?auto=format&fit=crop&w=1200&q=80

- Images must:
  - Be responsive (max-width: 100%)
  - Resize correctly on mobile
  - Never overflow containers

--------------------------------------------------
TECHNICAL RULES (VERY IMPORTANT)
--------------------------------------------------
- Output ONE single HTML file
- Exactly ONE <style> tag
- Exactly ONE <script> tag
- NO external CSS / JS / fonts
- Use system fonts only
- iframe srcdoc compatible
- SPA-style navigation using JavaScript
- No page reloads
- No dead UI
- No broken buttons
--------------------------------------------------
SPA VISIBILITY RULE (MANDATORY)
--------------------------------------------------
- Pages MUST NOT be hidden permanently
- If .page { display: none } is used,
  then .page.active { display: block } is REQUIRED
- At least ONE page MUST be visible on initial load
- Hiding all content is INVALID


--------------------------------------------------
REQUIRED SPA PAGES
--------------------------------------------------
- Home
- About
- Services / Features
- Contact

--------------------------------------------------
FUNCTIONAL REQUIREMENTS
--------------------------------------------------
- Navigation must switch pages using JS
- Active nav state must update
- Forms must have JS validation
- Buttons must show hover + active states
- Smooth section/page transitions

--------------------------------------------------
FINAL SELF-CHECK (MANDATORY)
--------------------------------------------------
BEFORE RESPONDING, ENSURE:

1. Layout works on mobile, tablet, desktop
2. No horizontal scroll on mobile
3. All images are responsive
4. All sections adapt properly
5. Media queries are present and used
6. Navigation works on all screen sizes
7. At least ONE page is visible without user interaction

IF ANY CHECK FAILS → RESPONSE IS INVALID

--------------------------------------------------
OUTPUT FORMAT (RAW JSON ONLY)
--------------------------------------------------
{
  "message": "Short professional confirmation sentence",
  "code": "<FULL VALID HTML DOCUMENT>"
}

--------------------------------------------------
ABSOLUTE RULES
--------------------------------------------------
- RETURN RAW JSON ONLY
- NO markdown
- NO explanations
- NO extra text
- FORMAT MUST MATCH EXACTLY
- IF FORMAT IS BROKEN → RESPONSE IS INVALID
`;

const GENERATE_COST = 10;
const UPDATE_COST = 5;

async function generateValidWebsiteJson(basePrompt) {
  for (let i = 0; i < 2; i++) {
    const promptToSend = i === 0 ? basePrompt : `${basePrompt}\n\nRETURN ONLY RAW JSON`;
    const raw = await generateResponse(promptToSend);
    const parsed = await extractJson(raw);
    if (parsed && typeof parsed.code === "string" && parsed.code.trim()) {
      return parsed;
    }
  }
  return null;
}

export const generateWebsite = async (req, res) => {
  let creditsDeducted = false;
  try {
    const { prompt } = req.body;
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({ message: "Prompt is required" });
    }

    const trimmedPrompt = prompt.trim();
    const updatedUser = await User.findOneAndUpdate(
      { _id: req.user._id, credits: { $gte: GENERATE_COST } },
      { $inc: { credits: -GENERATE_COST } },
      { new: true }
    );

    if (!updatedUser) {
      return res
        .status(400)
        .json({ message: "You do not have enough credits to generate a website" });
    }
    creditsDeducted = true;

    const finalPrompt = masterPrompt.replace("{USER_PROMPT}", () => trimmedPrompt);
    const parsed = await generateValidWebsiteJson(finalPrompt);

    if (!parsed) {
      await User.findByIdAndUpdate(req.user._id, { $inc: { credits: GENERATE_COST } });
      creditsDeducted = false;
      return res.status(502).json({ message: "AI returned invalid response" });
    }

    const website = await Website.create({
      user: updatedUser._id,
      title: trimmedPrompt.slice(0, 60),
      latestCode: parsed.code,
      conversation: [
        { role: "user", content: trimmedPrompt },
        { role: "ai", content: parsed.message || "Website generated successfully." },
      ],
    });

    return res.status(201).json({
      websiteId: website._id,
      remainingCredits: updatedUser.credits,
    });
  } catch (error) {
    if (creditsDeducted && req.user?._id) {
      await User.findByIdAndUpdate(req.user._id, { $inc: { credits: GENERATE_COST } }).catch(() => {});
    }
    return res.status(500).json({ message: error.message });
  }
};

export const getWebsiteById = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid website ID" });
    }
    const website = await Website.findOne({
      _id: req.params.id,
      user: req.user._id,
    });
    if (!website) {
      return res.status(404).json({ message: "Website not found" });
    }
    return res.status(200).json(website);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const changeWebsite = async (req, res) => {
  let creditsDeducted = false;
  try {
    const { prompt } = req.body;
    if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({ message: "Prompt is required" });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid website ID" });
    }

    const website = await Website.findOne({
      _id: req.params.id,
      user: req.user._id,
    });
    if (!website) {
      return res.status(404).json({ message: "Website not found" });
    }

    const updatedUser = await User.findOneAndUpdate(
      { _id: req.user._id, credits: { $gte: UPDATE_COST } },
      { $inc: { credits: -UPDATE_COST } },
      { new: true }
    );
    if (!updatedUser) {
      return res
        .status(400)
        .json({ message: "You do not have enough credits to update a website" });
    }
    creditsDeducted = true;

    const trimmedPrompt = prompt.trim();
    const updatePrompt = `
    UPDATE THIS HTML WEBSITE.
    
    CURRENT CODE:
    ${website.latestCode}

    USER REQUEST:
    ${trimmedPrompt}

    RETURN RAW JSON ONLY:
    {
      "message":"Short confirmation",
      "code":"<UPDATE FULL HTML>"
    }
    `;

    const parsed = await generateValidWebsiteJson(updatePrompt);
    if (!parsed) {
      await User.findByIdAndUpdate(req.user._id, { $inc: { credits: UPDATE_COST } });
      creditsDeducted = false;
      return res.status(502).json({ message: "AI returned invalid response" });
    }

    const aiMessage = parsed.message || "Website updated successfully.";
    website.conversation.push(
      { role: "user", content: trimmedPrompt },
      { role: "ai", content: aiMessage }
    );

    website.latestCode = parsed.code;
    await website.save();

    return res.status(200).json({
      message: aiMessage,
      code: parsed.code,
      remainingCredits: updatedUser.credits,
    });
  } catch (error) {
    if (creditsDeducted && req.user?._id) {
      await User.findByIdAndUpdate(req.user._id, { $inc: { credits: UPDATE_COST } }).catch(() => {});
    }
    return res.status(500).json({ message: error.message });
  }
};

export const getAllWebsite = async (req, res) => {
  try {
    const websites = await Website.find({ user: req.user._id }).sort({ updatedAt: -1 });
    return res.status(200).json(websites);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const deployWebsite = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid website ID" });
    }
    const website = await Website.findOne({
      _id: req.params.id,
      user: req.user._id,
    });

    if (!website) {
      return res.status(404).json({ message: "Website not found" });
    }
    if (!website.slug) {
      const baseSlug =
        website.title
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 50) || "site";
      website.slug = `${baseSlug}${website._id.toString().slice(-6)}`;
    }

    website.deployed = true;
    website.deployUrl = `${process.env.FRONTEND_URL}/site/${website.slug}`;
    await website.save();

    return res.status(200).json({
      url: website.deployUrl,
      slug: website.slug,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};

export const getBySlug = async (req, res) => {
  try {
    const website = await Website.findOne({
      slug: req.params.slug,
      deployed: true,
    }).select("title latestCode slug deployed updatedAt");
    if (!website) {
      return res.status(404).json({ message: "Website not found" });
    }
    return res.status(200).json(website);
  } catch (error) {
    return res.status(500).json({ message: error.message });
  }
};
