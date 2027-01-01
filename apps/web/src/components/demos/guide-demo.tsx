"use client";

import { GuideSpotlight } from "@registry/guide/registry/base-nova/guide/guide-spotlight";
import {
  TourDescription,
  TourFrame,
  TourTitle,
} from "@registry/guide/registry/base-nova/guide/tour-frame";
import {
  createGuideManager,
  createGuideStep,
  defineGuide,
  localStorageAdapter,
  onPage,
} from "@ui-registries/guide";
import {
  GuideRoot,
  useGuide,
  useGuideAnchor,
} from "@ui-registries/guide/react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const createProject = createGuideStep({ id: "projects.create", align: "end" });
const projectView = createGuideStep({ id: "projects.view" });
const inviteMember = createGuideStep({ id: "members.invite", align: "end" });

const onboarding = defineGuide({
  id: "onboarding",
  steps: [
    ...onPage("/projects", [createProject, projectView]),
    ...onPage("/members", [inviteMember]),
  ],
});

// A second guide on the same page: it reuses a step, and its content.
const whatsNew = defineGuide({
  id: "whats-new",
  steps: onPage("/projects", [projectView]),
});

const guides = createGuideManager({
  guides: [onboarding, whatsNew],
  storage: localStorageAdapter({ prefix: "guide-demo:" }),
});

const PAGES = [
  { path: "/projects", label: "Projects" },
  { path: "/members", label: "Members" },
] as const;
const VIEWS = ["grid", "list"] as const;
type View = (typeof VIEWS)[number];

const INITIAL_PROJECTS = ["Website", "Mobile app"];
const MEMBERS = ["Ada Lovelace", "Grace Hopper", "Alan Turing"];

function CreateProjectButton({
  count,
  onCreate,
}: {
  count: number;
  onCreate: () => void;
}) {
  const { ref } = useGuideAnchor(createProject, {
    content: (ctx) => (
      <>
        <TourTitle ctx={ctx}>Create a project</TourTitle>
        <TourDescription ctx={ctx}>
          {`The button still works during the tour. Try it: you have ${count} projects.`}
        </TourDescription>
      </>
    ),
  });
  return (
    <Button onClick={onCreate} ref={ref} size="sm">
      New project
    </Button>
  );
}

function ViewToggle({
  onChange,
  view,
}: {
  onChange: (view: View) => void;
  view: View;
}) {
  const { ref } = useGuideAnchor(projectView, {
    content: (ctx) => (
      <>
        <TourTitle ctx={ctx}>Grid or list</TourTitle>
        <TourDescription ctx={ctx}>
          Both guides share this step. Its content is written once.
        </TourDescription>
      </>
    ),
  });
  return (
    <div className="flex rounded-lg border p-0.5" ref={ref}>
      {VIEWS.map((option) => (
        <button
          aria-pressed={option === view}
          className="rounded-md px-2 py-0.5 text-muted-foreground text-xs capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:text-foreground"
          key={option}
          onClick={() => onChange(option)}
          type="button"
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function Projects() {
  const [projects, setProjects] = useState(INITIAL_PROJECTS);
  const [view, setView] = useState<View>("grid");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ViewToggle onChange={setView} view={view} />
        <CreateProjectButton
          count={projects.length}
          onCreate={() =>
            setProjects((current) => [
              ...current,
              `Project ${current.length + 1}`,
            ])
          }
        />
      </div>
      <div
        className={cn(
          "grid gap-2",
          view === "grid" && "grid-cols-2 sm:grid-cols-3"
        )}
      >
        {projects.map((project) => (
          <div className="rounded-lg border px-3 py-2.5 text-sm" key={project}>
            {project}
          </div>
        ))}
      </div>
    </>
  );
}

function Members() {
  const { ref } = useGuideAnchor(inviteMember, {
    content: (ctx) => (
      <>
        <TourTitle ctx={ctx}>Invite your team</TourTitle>
        <TourDescription ctx={ctx}>
          The guide changed page to get here. Previous goes back to Projects.
        </TourDescription>
      </>
    ),
  });
  return (
    <>
      <div className="flex justify-end">
        <Button ref={ref} size="sm">
          Invite
        </Button>
      </div>
      <div className="grid gap-2">
        {MEMBERS.map((member) => (
          <div className="rounded-lg border px-3 py-2.5 text-sm" key={member}>
            {member}
          </div>
        ))}
      </div>
    </>
  );
}

function DemoControls() {
  const { state, start, resetRecord } = useGuide();
  const record = state.records.onboarding;
  const resumable = record?.status === "in-progress";
  return (
    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-4 py-3">
      <Button onClick={() => start("onboarding")} size="sm">
        {resumable ? "Resume the tour" : "Take the tour"}
      </Button>
      <Button onClick={() => start("whats-new")} size="sm" variant="outline">
        What's new
      </Button>
      <output className="ml-auto font-mono text-muted-foreground text-xs">
        {`onboarding: ${record?.status ?? "no record"}`}
      </output>
      <Button
        disabled={!record}
        onClick={() => resetRecord("onboarding")}
        size="sm"
        variant="ghost"
      >
        Reset
      </Button>
    </div>
  );
}

/** The veil and the frame cover the whole page: they render in the body. */
function GuideLayer() {
  const { state: running } = useGuide((state) => state.run !== null);
  return running
    ? createPortal(
        <>
          <GuideSpotlight />
          <TourFrame />
        </>,
        document.body
      )
    : null;
}

export function GuideDemo() {
  // The pages live in memory here. In an app, pass your own router.
  const [pathname, setPathname] = useState<string>("/projects");

  // Leaving the docs page (browser back) ends the tour.
  useEffect(
    () => () => {
      guides.end();
    },
    []
  );

  return (
    <GuideRoot manager={guides} router={{ pathname, navigate: setPathname }}>
      <DemoControls />
      <div className="grid min-h-64 grid-rows-[auto_1fr] sm:grid-cols-[9rem_1fr] sm:grid-rows-1">
        <nav
          aria-label="Demo pages"
          className="flex gap-1 border-b p-3 sm:flex-col sm:border-r sm:border-b-0"
        >
          {PAGES.map(({ path, label }) => (
            <button
              aria-current={path === pathname ? "page" : undefined}
              className="rounded-md px-2 py-1 text-left text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
              key={path}
              onClick={() => setPathname(path)}
              type="button"
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="flex flex-col gap-4 p-4">
          {pathname === "/members" ? <Members /> : <Projects />}
        </div>
      </div>
      <GuideLayer />
    </GuideRoot>
  );
}
