/**
 * The Knowledge Base: every help guide, as data.
 *
 * Lifted out of the web Help page so the field app can show the same articles
 * natively instead of opening a signed-in web page in a browser that has no
 * session. One list, two renderers: the web page draws it as an accordion with
 * a category rail, the phone as a searchable list. Icons are named rather than
 * imported so this module stays free of any UI library; each app maps the name
 * to its own icon set.
 */

import { SHOW_WORKFLOWS } from "./workflow-stages";

export type HelpIconId =
  | "folder-kanban"
  | "camera"
  | "check-square"
  | "clipboard-check"
  | "workflow"
  | "video"
  | "file-text"
  | "folder-open"
  | "layout-template"
  | "users"
  | "layers"
  | "map"
  | "settings";

export type HelpGuide = {
  id: string;
  title: string;
  summary: string;
  steps: string[];
  tips?: string[];
};

export type HelpCategory = {
  id: string;
  title: string;
  icon: HelpIconId;
  blurb: string;
  guides: HelpGuide[];
};

/*
 * These articles are written against the app as it is, not as it once was.
 * Three failure modes had accumulated, and they are the ones to check for the
 * next time this file is edited:
 *
 *   1. A thing was renamed and the article kept the old word. "Report issue"
 *      became Feedback, Showcases became Portfolio, and the AI stopped having
 *      a product name at all.
 *   2. A thing was rebuilt and the article kept the old steps. Roles went from
 *      Owner/Admin/Member/Viewer to the matrix in
 *      packages/shared/src/team-permissions.ts - Owner, Admin, Manager,
 *      Standard, Restricted - plus a subcontractor tier that is not a team
 *      role at all and does not occupy a seat.
 *   3. A thing shipped and no article followed. Blueprints, Portfolio and
 *      Tasks were entirely undocumented, which is worse than a stale article:
 *      searching for them returned nothing, so the page implied they did not
 *      exist.
 *
 * Plan gates and role gates are stated in the article rather than left for
 * someone to discover at the moment they press the button.
 */
const ALL_HELP_CATEGORIES: readonly HelpCategory[] = [
  {
    id: "projects",
    title: "Projects & pipelines",
    icon: "folder-kanban",
    blurb: "Create jobs, group them, and move them through your stages.",
    guides: [
      {
        id: "create-project",
        title: "Create a project",
        summary: "Start a job from a template, or from blank.",
        steps: [
          "Open Projects in the sidebar and click Create project.",
          "On the Team plan the first step is choosing a template. Pick one, or Start blank. If your trade has a default template it is already selected for you.",
          "Enter the address (this is what pins the job on the Map), then the project name, client and job number.",
          "Click Create & start taking photos. Everything the template carries is created on the project straight away.",
        ],
        tips: [
          "Below the Team plan there is no template step, so you go straight to the details form.",
        ],
      },
      {
        id: "project-tabs",
        title: "What each project tab holds",
        summary: "Photos, Documents, Reports, Checklists, Walkthroughs, Tasks.",
        steps: [
          "Photos: everything captured on the job. Select photos here to tag, share, or generate a document from them.",
          "Documents: paperwork produced from your document templates.",
          "Reports: client-ready reports, written by you or by AI.",
          "Checklists: the work the crew runs on site.",
          "Tasks: who is doing what, by when.",
          "To see when the job was done, read the On site line at the top of the project. On the website, pick a day above the photos to see only that day; in the app, the days are in the dot menu beside Select.",
        ],
      },
      {
        id: "project-groups",
        title: "Group related projects",
        summary: "Bundle jobs that belong to one client or programme.",
        steps: [
          "Open Projects, switch to the Groups tab and click New Group.",
          "Name it (for example, Starbucks Locations) and add a description.",
          "Add the projects that belong to it, then open the group for a view across all of them at once.",
        ],
      },
      {
        id: "pipelines",
        title: "Track jobs on a pipeline",
        summary: "Drag a project from one stage to the next.",
        steps: [
          "Open All tools in the sidebar, choose Pipelines and click New Pipeline.",
          "Name the pipeline and set its stages, in the order work moves through them.",
          "Add projects to the board. Each project sits in one stage at a time, and dragging its card is what changes that stage.",
        ],
      },
    ],
  },
  {
    id: "photos",
    title: "Photo capture & tagging",
    icon: "camera",
    blurb: "Capture, annotate, tag and organise site photos.",
    guides: [
      {
        id: "capture",
        title: "Capture photos on site",
        summary: "Shoot into a project without leaving the app.",
        steps: [
          "Open a project and tap the round camera button at the bottom-right. From anywhere else in the app, the same button shoots into your most recent project.",
          "Choose a capture mode along the bottom: Picture, Before/After, Untagged, Scan, Video or Walkthrough. Measure is on the Pro and Team plans.",
          "Take the shot, then add a caption (there is a Voice button if you would rather dictate it) and any tags.",
          "Save. Photos are geotagged and timestamped automatically, and upload in the background.",
        ],
        tips: [
          "Scan mode captures documents and saves them as a PDF. In the phone app it uses the phone's own document scanner, takes several pages and reads the text on them.",
          "Video and Walkthrough hand off to the walkthrough recorder, which captures narration alongside the photos.",
        ],
      },
      {
        id: "annotate",
        title: "Annotate & mark up a photo",
        summary: "Draw arrows, circles, and text directly on any photo.",
        steps: [
          "Open the photo from the Gallery or a project, then click the pencil (Annotate).",
          "Pick a tool: Freehand, Line, Arrow, Circle, Rectangle, Text or Timestamp. Measure is on the Pro and Team plans.",
          "To hide something, draw a Circle or Rectangle over it, then tap Fill. The shape turns solid; change its color any time.",
          "Crop, rotate and adjust sit in the same toolbar.",
          "Save. The mark-up is stored as a new photo captioned “Annotated: …”, so the original is left untouched. If you covered something up, the project’s share link shows customers only the covered copy; your team still sees both. Delete the copy and the original shows there again.",
        ],
      },
      {
        id: "tags",
        title: "Tag photos & bulk-tag",
        summary: "Group photos by trade, area, or custom tag.",
        steps: [
          "Select one or more photos and click Tag in the action bar.",
          "Tick any existing tags, or type into Add new tag to create one on the spot.",
          "Filter the Gallery by tag from the Tags chip in the toolbar.",
        ],
        tips: [
          "Photo tags and project labels are two different catalogues. Labels, which file projects and templates by trade, region or priority, are managed under Templates, Labels tab.",
        ],
      },
    ],
  },
  {
    id: "tasks",
    title: "Tasks",
    icon: "check-square",
    blurb: "Assign work, set priorities and due dates, and track it to done.",
    guides: [
      {
        id: "create-task",
        title: "Create and assign a task",
        summary: "Assignee, priority, due date, and the photos it is about.",
        steps: [
          "Open a project and go to the Tasks tab.",
          "Type into “Add a task” and press Enter for a quick one, or click Add task for the full form.",
          "Set the assignee. One person holds a task; anyone else you want kept in the loop is copied in from the task's Activity.",
          "Set a priority (Low, Normal, High or Urgent) and a due date.",
          "Attach photos if the task is about something you have already shot, then save.",
        ],
        tips: [
          "If the person you assign has not confirmed their email address yet, you get a warning before it saves. They still receive the email about it.",
        ],
      },
      {
        id: "task-status",
        title: "Move a task through its statuses",
        summary: "Open, In progress, Done.",
        steps: [
          "Click the status circle on a task row to advance it.",
          "The counts above the list are filters: click one to show only those tasks.",
          "A task with photos attached is completed by its photos, so ticking off the last photo closes the task.",
        ],
      },
      {
        id: "task-bulk",
        title: "Change many tasks at once",
        summary: "Reassign or re-date a whole selection in one go.",
        steps: [
          "Tick the checkbox on several tasks. A bulk bar appears.",
          "Set the assignee, priority, due date or status for the entire selection.",
        ],
      },
      {
        id: "task-notifications",
        title: "Who gets told about a task",
        summary: "What triggers an email, and how to change it.",
        steps: [
          "Assigning a task emails the assignee. Comments and mentions in a task's Activity notify the people on it.",
          "Each person controls their own email under Account & settings, Notifications: tasks assigned to me, comments and mentions, tasks I am copied in on, and work I assigned is done.",
          "The in-app bell always shows everything, whether or not email is switched on.",
        ],
      },
    ],
  },
  {
    id: "checklists",
    title: "Checklists",
    icon: "clipboard-check",
    blurb: "Flat task lists for QA, punch, and safety walks.",
    guides: [
      {
        id: "apply-checklist",
        title: "Add a checklist to a project",
        summary: "Use a saved template, or start from blank.",
        steps: [
          "Open a project and go to the Checklists tab.",
          "Click New checklist. Choose Blank checklist to type your own items, or pick one of your saved templates from the same menu.",
          "Work through the items on site. Each one records who completed it and when.",
        ],
      },
      {
        id: "create-checklist-template",
        title: "Create a reusable checklist template",
        summary: "Save a checklist so the whole team can apply it to any project.",
        steps: [
          "Open Templates in the sidebar, go to the Checklists tab, then click New checklist.",
          "Name the template and add its items.",
          "Give each item an answer type: Checkbox, Pass / Fail, Yes / No, Rating (1-5), Numeric, or Text / Notes.",
          "Mark the items the crew must answer as required, then save. The template is now offered on every project.",
        ],
        tips: [
          "Templates need the Pro or Team plan. Creating and editing them needs the Owner or Admin role.",
        ],
      },
    ],
  },
  {
    id: "workflows",
    title: "Workflows",
    icon: "workflow",
    blurb: "Multi-phase processes with photo prompts and sign-offs.",
    guides: [
      {
        id: "workflow-vs-checklist",
        title: "Workflows vs Checklists: what's the difference?",
        summary: "Both track work; workflows add phases and sign-off.",
        steps: [
          "A checklist is a single flat list of items, good for QA, punch lists and safety walks.",
          "A workflow is a multi-phase process, for example Site assessment, then Removal, then Installation, then Testing, then Sign-off.",
          "Each phase holds its own steps, and can require a signature before the job moves on.",
        ],
      },
      {
        id: "create-workflow",
        title: "Create a workflow template",
        summary: "Design a repeatable multi-phase job process.",
        steps: [
          "Open Templates in the sidebar, go to the Workflows tab and click New workflow.",
          "Name it, then add phases in the order the work actually happens.",
          "Inside a phase, add steps. A step is a Checklist item (the crew ticks it off), a Photo prompt (the crew must capture a photo), or a Note field (the crew types a short answer).",
          "Tick Requires sign-off on any phase that has to be signed before the next one starts, then save.",
        ],
      },
      {
        id: "track-workflow",
        title: "Run a workflow on a project",
        summary: "Move through the phases as work is completed.",
        steps: [
          "Open a project, go to the Workflows tab and click Add workflow.",
          "Pick one of your workflow templates. Workflows always start from a template, so if the menu is empty, build one under Templates first.",
          "Complete the steps in the current phase, capture the photos it asks for, and collect the sign-off.",
          "Finishing a phase unlocks the next one.",
        ],
      },
    ],
  },
  {
    id: "walkthroughs",
    title: "Walkthroughs",
    icon: "video",
    blurb: "Narrated video tours of a job site.",
    guides: [
      {
        id: "record-walkthrough",
        title: "Record a walkthrough",
        summary: "Capture a narrated tour of the site.",
        steps: [
          "Open a project, go to the Walkthroughs tab and click Record walkthrough.",
          "Allow camera and microphone access, then narrate as you walk. Take photos as you go.",
          "Stop when you are finished. The recording uploads and its AI Summary is written automatically.",
        ],
        tips: [
          "Recording is on the Pro and Team plans. One take can run up to 10 minutes on Starter, 15 on Pro and 20 on Team. A longer job is simply more than one walkthrough.",
        ],
      },
      {
        id: "walkthrough-ai-summary",
        title: "The AI Summary of a walkthrough",
        summary: "A short recap of one walk, with every photo described.",
        steps: [
          "Open a finished walkthrough. You get the recording, with the photos you took along the way beneath it.",
          "Open its Summary from the same page. It is a short recap of that one walk, written from what you said and the photos you took.",
          "Every photo in it has a note on what was being done in that shot. Click the text or a note to correct it.",
        ],
        tips: [
          "Each walkthrough has one Summary. It is written once and you edit it from there. Try again shows only if AI could not write it, and if you delete it you can have a new one written.",
          "Photos that finish uploading later are added on their own, unless you have already edited the Summary.",
          "A Summary is not a report and does not count toward your monthly AI reports. For the full document with a title page, make a report from the walkthrough.",
          "A recording nobody spoke over still gets a Summary. It is written from the photos and their captions instead, and says so rather than inventing narration.",
        ],
      },
      {
        id: "walkthrough-report",
        title: "Turn a walkthrough into a report",
        summary: "Narration and photos in, structured write-up out.",
        steps: [
          "Open a project, go to the Reports tab, click New report and choose A walkthrough under Write it for me. AI turns the narration and the photos into a structured report.",
          "Edit any section, then share the link or download the PDF.",
        ],
        tips: [
          "Recorded walkthroughs, and the AI reports made from them, are on the Pro and Team plans.",
        ],
      },
      {
        id: "share-walkthrough",
        title: "Share a walkthrough with a client",
        summary: "Send a link, no login required.",
        steps: [
          "Open the walkthrough and click Share. That switches on a public link and copies it.",
          "Click PDF to download the same summary as a document instead.",
          "Anyone with the link can view it without an account. Switch the link off again whenever you like.",
        ],
      },
    ],
  },
  {
    id: "reports",
    title: "Reports & documents",
    icon: "file-text",
    blurb: "Client-ready PDFs and paperwork built from your photos.",
    guides: [
      {
        id: "create-report",
        title: "Make a report",
        summary: "Write it yourself, or have AI write the first draft.",
        steps: [
          "Open a project, go to the Reports tab and click New report.",
          "Write it myself starts blank or from a report template. The job's name, address and client are filled in for you.",
          "Write it for me has AI write the first draft from the whole job, from photos you pick, or from a walkthrough you recorded. Choose how many photos go on a page first. All three give you the same report: a title page, sections with photos, and a conclusion.",
          "Check it, edit anything you like, then share it by link or download the PDF.",
          "Every report is in the Reports tab, marked with how it was made.",
        ],
        tips: [
          "AI reports: 3 a month on Starter, 100 a month per person on Pro, unlimited on Team. Reports you write yourself are unlimited on every plan, and report templates are on Pro and Team.",
          "If AI cannot finish a draft, the report is still saved without its text and tells you so. It does not count toward your month.",
        ],
      },
      {
        id: "sign-own-pdf",
        title: "Get your own PDF signed",
        summary: "Put signature and other boxes on a contract you already use.",
        steps: [
          "Open a project and go to Documents. Press Add beside a folder, then Upload a PDF.",
          "Pick who fills a box in, then put a signature, initials, check box, date or text box on the page and drag it into place. Your PDF itself never changes.",
          "Press Send. Each person gets a private link by email and signs on their own phone or computer, one after the other.",
          "The document shows who it is waiting on. Once everybody has signed, they all get the signed copy.",
        ],
        tips: [
          "Save it as a template to use the same PDF and boxes on the next job.",
          "PDFs in an Invoices folder are kept and shared with a link, not signed.",
        ],
      },
      {
        id: "generate-document",
        title: "Use selected photos in a report",
        summary: "Pick the photos first, then say what to make.",
        steps: [
          "Select photos in a project or in the Gallery.",
          "Click Report, then New report, to write one yourself with those photos in it or have AI write one from them. Add to existing report files them into one you already have.",
          "Contracts, invoices, timesheets and forms are in the project's Documents tab, under New document.",
          'Your Daily Log is not in either menu, because you never have to ask for it: it writes itself when you finish adding photos. See "Your daily log, written for you".',
        ],
      },
      {
        id: "daily-log",
        title: "Your daily log, written for you",
        summary: "It appears when you finish adding photos.",
        steps: [
          "Add photos to a project, from the camera or from your device.",
          "When the upload finishes, what was done is written into today's Daily Log and the card appears under the photo grid.",
          "Come back later the same day and the next batch is added to the same log rather than starting a new one.",
          "Open it to read or edit the whole day. Anything you type there is kept: later sessions are appended, never written over.",
        ],
        tips: [
          "The Daily Log is internal only and is not shared with clients. It is deliberately not in the Reports tab, which holds the reports you hand over.",
        ],
      },
    ],
  },
  {
    id: "blueprints",
    title: "Project templates",
    icon: "folder-open",
    blurb: "One bundle that sets a whole job up in a single click.",
    guides: [
      {
        id: "blueprint-what",
        title: "What a project template is",
        summary: "The whole job setup, bundled and reusable.",
        steps: [
          "A project template is a complete job setup in one bundle: the checklists the crew runs, the walkthrough shot lists it works to, the paperwork it produces, and the labels that file it.",
          "The pieces themselves live on their own tabs beside it: Checklists and Documents. A project template only points to them, so editing a checklist updates every project template that uses it.",
          "Reports are not part of it. Start one on the job itself, with New report in its Reports tab, where your report templates are offered.",
          "Find them under Templates in the sidebar. They used to be called Blueprints.",
        ],
      },
      {
        id: "create-blueprint",
        title: "Create a project template",
        summary: "Start from a pre-built one, or build your own.",
        steps: [
          "Open Templates in the sidebar. You land on your project templates.",
          "Click “Use a pre-built template” to install a complete worked example, or New template to build your own.",
          "Open the template and use the Add links to put in checklists and documents. Each change saves as you make it.",
          "Use the arrows to reorder and the X to remove. Rename or edit changes its name, trade and description. Duplicate, Archive and Delete are under More actions.",
        ],
        tips: [
          "Set a Trade on the template and tick “Default for that trade”, and a new project of that trade starts pre-selected on it. Only one template per trade can be the default.",
        ],
      },
      {
        id: "apply-blueprint",
        title: "Use a template on projects",
        summary: "One click on a new job, or a dozen already running.",
        steps: [
          "Open the template and click Use on a project.",
          "Tick one project or a dozen. Nothing is created until you confirm.",
          "Everything lands in the matching project tab, pre-filled with that project's details. The result screen lists exactly what was created on each job.",
          "To start a fresh job from it instead, click Start a project.",
        ],
        tips: [
          "Building project templates is available on Pro and Team. Applying them to projects is a Team plan feature, enforced on the server as well as in the app.",
        ],
      },
    ],
  },
  {
    id: "templates",
    title: "Templates library",
    icon: "layout-template",
    blurb: "The shared library every project draws from.",
    guides: [
      {
        id: "templates-hub",
        title: "Templates hub",
        summary: "Eight tabs, one place to manage every reusable piece.",
        steps: [
          "Open Templates in the sidebar. Project templates come first, and bundle everything below it into one job setup.",
          "Checklists holds flat item lists.",
          "Walkthroughs holds shot lists: the sequence of shots a crew works through, so the same job is documented the same way every time.",
          "Documents holds Word-style templates with placeholders that auto-fill from project data. Reports holds report layouts.",
          "Label sets bundles related labels so you can apply them together. Labels is the catalogue of the individual labels themselves.",
          "Create, edit, duplicate, archive or delete from any tab. Anything you save from inside a project lands here too.",
        ],
      },
      {
        id: "templates-access",
        title: "Who can use and edit templates",
        summary: "The plan gate and the role gate are different.",
        steps: [
          "Templates need the Pro or Team plan. Below that, the section shows an upgrade card instead.",
          "Everyone on the plan can apply templates to their own projects.",
          "The owner, admins and managers can create or edit them, and so can a position with that switched on. Everybody else uses them inside a job.",
        ],
      },
    ],
  },
  {
    id: "teams",
    title: "Team, positions & permissions",
    icon: "users",
    blurb: "Invite your crew, set what they can reach, and bring in subcontractors.",
    guides: [
      {
        id: "invite",
        title: "Invite a teammate",
        summary: "Add a crew member to your workspace.",
        steps: [
          "Open Team in the sidebar and click Invite teammate.",
          "Enter their email and pick their position. Technician is chosen for you.",
          "To change it later, pick another position on their row.",
        ],
        tips: [
          "Below the Team plan the invite dialog shows how many seats you have left. Subcontractors never use a seat.",
        ],
      },
      {
        id: "roles",
        title: "Positions & permissions",
        summary: "The roles on a team: Owner, Admin, Manager, Technician, and your own.",
        steps: [
          "Owner: whoever created the account. Full control including billing, and the only position that cannot be removed or changed.",
          "Admin: the same access as the owner.",
          "Manager: runs jobs and crew, assigns tasks, sends contracts, edits templates and runs the Portfolio. Managers invite and manage technicians only. No billing. Team plan only.",
          "Technician: works on every job, and creates jobs and tasks. They move only their own photos and jobs to Trash.",
          "Technician, assigned jobs only: the same, but they see only the jobs you put them on, and do not create jobs. Team plan only.",
          "Your own positions (Team plan): on the Team page open Positions, then New position. Name it and choose what it can do. Changing it later reaches everybody who has it.",
        ],
        tips: [
          "A position prints as the person's job title on reports and documents. Type a different title on the Crew tab if you want one. It never changes what they can do.",
          "Deleting for good, billing and company details always stay with the owner and admins.",
        ],
      },
      {
        id: "job-scoping",
        title: "Limit somebody to certain jobs",
        summary: "They see only the jobs you choose.",
        steps: [
          "On the Team page, set their position to Technician, assigned jobs only.",
          "In the Assigned jobs column on their row, click Choose jobs.",
          "Tick the jobs they may open. With nothing ticked they see no jobs at all.",
        ],
        tips: [
          "Anybody can be put on a job's crew on every plan. Only this position is limited to those jobs, and it comes with the Team plan.",
        ],
      },
      {
        id: "subcontractors",
        title: "Give a subcontractor access",
        summary: "An outside crew, on named jobs, without a seat.",
        steps: [
          "Open Team in the sidebar and scroll to the Subcontractors panel.",
          "Click Invite subcontractor and enter their email, plus their company name if you want it shown next to their uploads.",
          "Tick the jobs they can reach, then send. They get their own login.",
          "On those jobs they can view and add photos, and nothing else. They cannot see billing, your team, or any other project.",
        ],
        tips: [
          "Subcontractor access is a Team plan feature, and a subcontractor does not occupy a paid seat.",
          "Only the account owner and Admins can invite or manage subcontractors.",
        ],
      },
    ],
  },
  {
    id: "portfolio",
    title: "Portfolio",
    icon: "layers",
    blurb: "A shareable mini-site of your best work.",
    guides: [
      {
        id: "portfolio-what",
        title: "What the Portfolio is",
        summary: "A public mini-site built from jobs you have already shot.",
        steps: [
          "Portfolio is a public mini-site made from work already in your account: one page per project, plus embeds for a website you already own.",
          "Open Portfolio in the sidebar. It has three tabs: Site (the mini-site itself), Projects (the pages that fill it), and Embeds (putting it on your own website).",
          "The band above the tabs is the publish switch. It tells you whether the site is live, and gives you its address.",
        ],
        tips: [
          "Only the Owner, Admins and Managers see the Portfolio. Everybody else on the team does not get the row or the page.",
          "Portfolio is a Team plan feature. On other plans the Owner still sees the row in the sidebar, with a padlock.",
        ],
      },
      {
        id: "portfolio-site",
        title: "Set up your portfolio site",
        summary: "A guided build, with a live preview beside it.",
        steps: [
          "Open Portfolio, then the Site tab. The first time through you get a guided build; you can switch to the full editor whenever you like.",
          "Work through the steps: Business (name, logo, brand colour), What you do, Cover, Where you work, About, Reviews, Contact, and Web address.",
          "The preview beside the form is exactly what visitors will see.",
          "Publish from the band at the top when you are happy with it.",
        ],
      },
      {
        id: "portfolio-projects",
        title: "Add a project page",
        summary: "Each item on the site is one project page.",
        steps: [
          "Open Portfolio, then the Projects tab, and click New project. Give it a title, for example “Kitchen & Bath Remodels”.",
          "In the builder, choose a cover photo, add a tagline and a description, then add sections and pull photos in from your real jobs.",
          "Back on the Projects tab, use the toggle to decide whether it shows on the site, and the star to badge it as featured.",
          "Drag the cards to set the order visitors see them in.",
        ],
      },
      {
        id: "portfolio-embeds",
        title: "Put your work on your own website",
        summary: "A gallery and a map you can paste anywhere.",
        steps: [
          "Open Portfolio, then the Embeds tab. There are two snippets: a website gallery and a website map.",
          "Copy a snippet and paste it into an Embed, Custom HTML or Code block on your own site.",
          "Embeds read from the same published work as your portfolio site, so they stay empty until something is published.",
        ],
        tips: [
          "If a snippet ends up somewhere it should not be, rotate the embed key. Any embed already installed elsewhere stops working until you paste the new snippet; your portfolio address is unaffected.",
        ],
      },
    ],
  },
  {
    id: "map",
    title: "Map & Gallery",
    icon: "map",
    blurb: "See jobs on a map, browse every photo in one place.",
    guides: [
      {
        id: "map",
        title: "Use the project map",
        summary: "Every project with an address, pinned.",
        steps: [
          "Open All tools in the sidebar and choose Maps.",
          "Filter with the chips at the top: Active, On hold, Completed, or All.",
          "Click a pin to open that project.",
        ],
        tips: [
          "A job only appears once its address has been located, so fill the address in when you create the project.",
        ],
      },
      {
        id: "gallery",
        title: "Browse the Gallery",
        summary: "Cross-project photo grid with filters.",
        steps: [
          "Open Gallery in the sidebar to see every photo across every project.",
          "Filter by project, by tag, or by a date range using the chips in the toolbar. Clear all resets them.",
          "Switch between Grid and Calendar with the toggle on the right.",
          "Click Select in the toolbar, or the tick box that appears on a photo as you hover it, to start picking. A bulk bar appears.",
          "Select photos to download, tag, print, share, generate a report from, hide, move to another project, or send to Trash.",
        ],
      },
    ],
  },
  {
    id: "account",
    title: "Account & workspace",
    icon: "settings",
    blurb: "Profile, notifications, deleted items, and feedback.",
    guides: [
      {
        id: "profile",
        title: "Update your profile",
        summary: "Change your name, photo, or phone.",
        steps: [
          "Click your name at the bottom of the sidebar to open Account & settings, then Profile.",
          "Edit the fields and click Save.",
          "Job titles for the crew are set by the owner or a manager, on the Teams page.",
        ],
      },
      {
        id: "notifications",
        title: "Manage notifications",
        summary: "Control what you are emailed about.",
        steps: [
          "Go to Account & settings, then Notifications.",
          "The master Email switch turns every notification email off at once.",
          "Under it, choose per event: tasks assigned to me, comments and mentions, tasks I am copied in on, and work I assigned is done.",
          "The in-app bell always shows everything. Invitations, password resets and other account email are always sent.",
        ],
        tips: [
          "Push alerts come through the Everlumen phone app. Sign in on your phone and allow notifications when asked.",
        ],
      },
      {
        id: "trash",
        title: "Restore something you deleted",
        summary: "Deleted projects and photos are recoverable for 60 days.",
        steps: [
          "Open Trash under Workspace tools at the bottom of the sidebar. The badge on it is how many items are waiting there.",
          "Each item shows how many days are left before it is removed for good.",
          "Restore what you need, or purge it yourself if you want it gone sooner.",
        ],
        tips: [
          "After 60 days items are removed automatically and cannot be recovered, so restore sooner rather than later.",
        ],
      },
      {
        id: "feedback",
        title: "Report a problem or suggest a feature",
        summary: "Both go straight to the team.",
        steps: [
          "Open Feedback under Workspace tools at the bottom of the sidebar.",
          "Choose Report a problem, or Suggest a feature.",
          "Describe it. Your device details are filled in for you, and you can attach screenshots to a problem report.",
          "We reply to the email address on your account if we need more detail.",
        ],
      },
    ],
  },
];

/**
 * The categories as shown. Workflows are hidden (SHOW_WORKFLOWS), so their
 * articles are too: a guide to a screen nobody can reach only confuses.
 */
export const HELP_CATEGORIES: readonly HelpCategory[] = SHOW_WORKFLOWS
  ? ALL_HELP_CATEGORIES
  : ALL_HELP_CATEGORIES.filter((c) => c.id !== "workflows");

/** Every guide id, in reading order. */
export const HELP_GUIDE_IDS: readonly string[] = HELP_CATEGORIES.flatMap((c) =>
  c.guides.map((g) => g.id),
);

/** Everything a guide can be matched on, lowercased. */
export function helpGuideHaystack(g: HelpGuide): string {
  return [g.title, g.summary, ...g.steps, ...(g.tips ?? [])].join(" ").toLowerCase();
}

/**
 * Categories with non-matching guides removed; empty categories drop out.
 *
 * A category-level match (its own title or blurb) keeps all of its guides, so
 * searching "workflows" shows the whole section rather than nothing.
 */
export function searchHelp(
  query: string,
  categories: readonly HelpCategory[] = HELP_CATEGORIES,
): HelpCategory[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...categories];
  return categories
    .map((cat) => {
      const catMatches = `${cat.title} ${cat.blurb}`.toLowerCase().includes(q);
      const guides = catMatches
        ? cat.guides
        : cat.guides.filter((g) => helpGuideHaystack(g).includes(q));
      return { ...cat, guides };
    })
    .filter((cat) => cat.guides.length > 0);
}
