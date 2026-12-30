// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { REAL_API_BASE_URL } from "../../../api/config";
import i18n from "../../../i18n";
import type { ScheduleSearch } from "../model/scheduleSearch";

let SchedulePage: typeof import("./SchedulePage").SchedulePage;
const scheduleEndpoint = `${REAL_API_BASE_URL}/businessunits/:businessUnit/groupactivities`;
const server = setupServer(
  http.get(`${REAL_API_BASE_URL}/services/groupactivityinstructors`, () => HttpResponse.json([])),
  http.get(`${REAL_API_BASE_URL}/products/groupactivities`, () => HttpResponse.json([])),
);
const clients: QueryClient[] = [];

function activity(id: number, name: string) {
  return {
    id,
    name,
    locations: [{ id: 1, name: "Studio" }],
    duration: {
      start: "2026-07-28T06:00:00.000Z",
      end: "2026-07-28T07:00:00.000Z",
    },
    slots: { leftToBook: 8, hasWaitingList: false },
  };
}

function TestPage({
  initialSearch,
  customerId: initialCustomerId,
  canSignIn,
}: {
  initialSearch: ScheduleSearch;
  customerId?: string;
  canSignIn?: boolean;
}) {
  const [search, setSearch] = useState(initialSearch);
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const signIn = async () => {
    setCustomerId("900001");
    return { customerId: "900001" };
  };
  return (
    <SchedulePage
      search={search}
      onSearchChange={setSearch}
      customerId={customerId}
      onSignIn={canSignIn ? signIn : undefined}
    />
  );
}

function renderPage(
  locations: number[],
  customerId?: string,
  search: Partial<ScheduleSearch> = {},
  canSignIn = false,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(queryClient);

  render(
    <QueryClientProvider client={queryClient}>
      <TestPage
        initialSearch={{
          date: "2026-07-28",
          locations,
          instructors: [],
          activityTypes: [],
          ...search,
        }}
        customerId={customerId}
        canSignIn={canSignIn}
      />
    </QueryClientProvider>,
  );

  return queryClient;
}

beforeAll(async () => {
  server.listen({ onUnhandledFrame: "error" });
  SchedulePage = (await import("./SchedulePage")).SchedulePage;
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-07-28T05:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
  window.localStorage.clear();
  clients.splice(0).forEach((client) => client.clear());
  server.resetHandlers();
});

afterAll(() => server.close());

describe("SchedulePage", () => {
  it.each(["classes", "rooms"] as const)(
    "waits for customer bookings before offering booking in %s",
    async (view) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-07-28T05:00:00.000Z"));
      let respond!: () => void;
      const responseReady = new Promise<void>((resolve) => {
        respond = resolve;
      });
      server.use(
        http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Available class")])),
        http.get(
          `${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`,
          async () => {
            await responseReady;
            return HttpResponse.json([]);
          },
        ),
      );
      renderPage([1], "900001", { view });
      await screen.findByText("Available class");
      if (view === "rooms")
        fireEvent.click(screen.getByRole("button", { name: /Available class/ }));
      try {
        expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
      } finally {
        respond();
      }
      expect(await screen.findByRole("button", { name: "Book" })).toBeTruthy();
    },
  );

  it.each(["classes", "rooms"] as const)(
    "offers recovery instead of booking when customer bookings fail in %s",
    async (view) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-07-28T05:00:00.000Z"));
      let requests = 0;
      server.use(
        http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Available class")])),
        http.get(`${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`, () =>
          ++requests === 1 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json([]),
        ),
      );
      renderPage([1], "900001", { view });
      await screen.findByText("Available class");
      await screen.findByRole("alert");
      expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      if (view === "rooms")
        fireEvent.click(screen.getByRole("button", { name: /Available class/ }));
      expect(await screen.findByRole("button", { name: "Book" })).toBeTruthy();
      expect(requests).toBe(2);
    },
  );

  it("does not report a shared class as missing until every location loads successfully", async () => {
    let requests = 0;
    server.use(
      http.get(scheduleEndpoint, ({ params }) => {
        if (Number(params.businessUnit) === 4128 && ++requests === 1)
          return new HttpResponse(null, { status: 503 });
        return HttpResponse.json([]);
      }),
    );
    renderPage([1, 4128], undefined, { activity: 101 });
    await screen.findByRole("alert");
    expect(
      screen.queryByText("This class could not be found or is no longer available."),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("This class could not be found or is no longer available."),
    ).toBeTruthy();
  });

  describe("today", () => {
    const startedClass = activity(101, "Morning class");
    const laterClass = {
      ...activity(102, "Evening class"),
      duration: { start: "2026-07-28T16:00:00.000Z", end: "2026-07-28T17:00:00.000Z" },
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-07-28T10:00:00.000Z"));
    });

    it("opens at the next class and folds the classes that have started", async () => {
      server.use(http.get(scheduleEndpoint, () => HttpResponse.json([startedClass, laterClass])));
      renderPage([1]);

      await screen.findByText("Evening class");
      const toggle = screen.getByRole("button", { name: /^Earlier today/ });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(toggle.textContent).toContain("1 class");
      expect(screen.queryByText("Morning class")).toBeNull();

      fireEvent.click(toggle);

      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("Morning class")).toBeTruthy();
    });

    it("opens the folded classes for a shared link to one of them", async () => {
      server.use(http.get(scheduleEndpoint, () => HttpResponse.json([startedClass, laterClass])));
      renderPage([1], undefined, { activity: 101 });

      expect(await screen.findByText("Morning class")).toBeTruthy();
      expect(
        screen.getByRole("button", { name: /^Earlier today/ }).getAttribute("aria-expanded"),
      ).toBe("true");
    });

    it("offers the next day once every class today has started", async () => {
      let requestedStart: string | null = null;
      server.use(
        http.get(scheduleEndpoint, ({ request }) => {
          requestedStart = new URL(request.url).searchParams.get("period.start");
          return HttpResponse.json(requestedStart?.startsWith("2026-07-27") ? [startedClass] : []);
        }),
      );
      renderPage([1]);

      expect(await screen.findByText("No more classes today.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Show tomorrow" }));

      await waitFor(() => expect(requestedStart).toBe("2026-07-28T22:00:00.000Z"));
      expect(screen.queryByRole("button", { name: /^Earlier today/ })).toBeNull();
    });

    it("does not fold classes on other days", async () => {
      server.use(http.get(scheduleEndpoint, () => HttpResponse.json([startedClass])));
      renderPage([1], undefined, { date: "2026-07-29" });

      await screen.findByText("Morning class");
      expect(screen.queryByRole("button", { name: /^Earlier today/ })).toBeNull();
    });
  });

  it("elevates the sticky controls only after the page scrolls beneath them", () => {
    server.use(http.get(scheduleEndpoint, () => HttpResponse.json([])));
    renderPage([1]);

    const page = screen.getByRole("main", { name: "Classes" });
    const controls = screen.getByRole("group", { name: "Schedule filters" }).parentElement;
    expect(controls?.getAttribute("data-elevated")).toBeNull();

    const pageRect = vi
      .spyOn(page, "getBoundingClientRect")
      .mockReturnValue({ top: -1 } as DOMRect);
    fireEvent.scroll(window);
    expect(controls?.getAttribute("data-elevated")).toBe("true");

    pageRect.mockReturnValue({ top: 0 } as DOMRect);
    fireEvent.scroll(window);
    expect(controls?.getAttribute("data-elevated")).toBeNull();
  });

  it("opens filters in a sheet over the schedule and closes it from the result count", async () => {
    server.use(http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Yoga")])));
    renderPage([1]);
    await screen.findByText("Yoga");

    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));

    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(screen.getByRole("region", { name: "Scheduled classes", hidden: true })).toBeTruthy();
    expect(await within(sheet).findByRole("heading", { name: "Location" })).toBeTruthy();

    fireEvent.click(within(sheet).getByRole("button", { name: "Show 1 class" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("region", { name: "Scheduled classes" })).toBeTruthy();
  });

  it("counts active filters on the Filters button", async () => {
    server.use(http.get(scheduleEndpoint, () => HttpResponse.json([])));
    renderPage([1], undefined, { instructors: [21] });

    expect(screen.getByRole("button", { name: /^Filters\s*,\s*2 active$/ })).toBeTruthy();
  });

  it("keeps immediate selections when the filter sheet is closed and reopened", async () => {
    server.use(
      http.get(scheduleEndpoint, () => HttpResponse.json([])),
      http.get(`${REAL_API_BASE_URL}/services/groupactivityinstructors`, () =>
        HttpResponse.json([{ id: 21, name: "Maya" }]),
      ),
    );
    renderPage([1]);

    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    const browseButtons = await screen.findAllByRole("button", { name: "Browse options" });
    fireEvent.click(browseButtons[0]!);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Maya" }));

    fireEvent.click(screen.getByRole("button", { name: "Close filters" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    const reopenedBrowseButtons = await screen.findAllByRole("button", { name: "Browse options" });
    fireEvent.click(reopenedBrowseButtons[0]!);

    expect(
      ((await screen.findByRole("checkbox", { name: "Maya" })) as HTMLInputElement).checked,
    ).toBe(true);
  });

  it("shows only classes with a favorite instructor or class type", async () => {
    window.localStorage.setItem(
      "hb-stunder.schedule-preferences",
      JSON.stringify({ version: 2, favoriteInstructorIds: [21], favoriteActivityTypeIds: [] }),
    );
    server.use(
      http.get(scheduleEndpoint, () =>
        HttpResponse.json([
          { ...activity(101, "Favorite yoga"), instructors: [{ id: 21, name: "Maya" }] },
          { ...activity(102, "Other class"), instructors: [{ id: 22, name: "Noah" }] },
        ]),
      ),
    );
    renderPage([1]);
    await screen.findByText("Other class");

    const favorites = screen.getByRole("button", { name: "Favorites" });
    fireEvent.click(favorites);

    expect(favorites.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Favorite yoga")).toBeTruthy();
    expect(screen.queryByText("Other class")).toBeNull();
  });

  it("explains how to add favorites when there are none", async () => {
    server.use(http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Yoga")])));
    renderPage([1], undefined, { favorites: true });

    expect(
      await screen.findByText(
        "You have no favorites yet. Star instructors or class types under Filters.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open filters" }));
    expect(await screen.findByRole("dialog", { name: "Filters" })).toBeTruthy();
  });

  it("switches between the list and the rooms", async () => {
    server.use(http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Yoga")])));
    renderPage([1]);
    await screen.findByText("Yoga");

    const list = screen.getByRole("radio", { name: "List" });
    expect((list as HTMLInputElement).checked ?? list.getAttribute("aria-checked")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Rooms" }));

    expect(await screen.findByLabelText("Room calendar", { selector: "div" })).toBeTruthy();
    expect(screen.getByRole("main", { name: "Rooms" })).toBeTruthy();
  });

  it("includes business unit names when multiple locations are enabled", async () => {
    server.use(
      http.get(scheduleEndpoint, ({ params }) => {
        const businessUnit = Number(params.businessUnit);
        const businessUnitName = businessUnit === 1 ? "Hagabadet i Haga" : "Drottningtorget";
        return HttpResponse.json([
          {
            ...activity(businessUnit, `Class ${businessUnit}`),
            businessUnit: { id: businessUnit, name: businessUnitName },
            locations: [{ id: businessUnit, name: `Studio ${businessUnit}` }],
          },
        ]);
      }),
    );

    renderPage([1, 4128]);

    expect(await screen.findByText("Studio 1, Hagabadet i Haga")).toBeTruthy();
    expect(await screen.findByText("Studio 4128, Drottningtorget")).toBeTruthy();
  });

  it("reconciles a customer booking to its schedule card by activity ID", async () => {
    server.use(
      http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Booked class")])),
      http.get(
        `${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`,
        ({ params }) => {
          expect(params.customerId).toBe("900001");
          return HttpResponse.json([
            { groupActivity: { id: 101 }, groupActivityBooking: { id: 700001 } },
          ]);
        },
      ),
    );

    renderPage([1], "900001");

    expect(screen.getByRole("main", { name: "Classes" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Classes" })).toBeNull();
    expect(await screen.findByText("Booked class")).toBeTruthy();
    expect(await screen.findByText("Already booked")).toBeTruthy();
  });

  it("books only after confirmation and reconciles the refetched booking", async () => {
    let bookingCreated = false;
    let postRequests = 0;
    server.use(
      http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Available class")])),
      http.get(`${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`, () =>
        HttpResponse.json(
          bookingCreated
            ? [{ groupActivity: { id: 101 }, groupActivityBooking: { id: 700001 } }]
            : [],
        ),
      ),
      http.post(
        `${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`,
        async ({ params, request }) => {
          postRequests += 1;
          expect(params.customerId).toBe("900001");
          expect(await request.json()).toEqual({
            groupActivity: 101,
            allowWaitingList: false,
          });
          bookingCreated = true;
          return new HttpResponse(null, { status: 201 });
        },
      ),
    );

    renderPage([1], "900001");

    const book = await screen.findByRole("button", { name: "Book" });
    fireEvent.click(book);
    expect(postRequests).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Confirm booking" }));

    expect(await screen.findByText("Already booked")).toBeTruthy();
    expect(postRequests).toBe(1);
    expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
  });

  describe("signed out", () => {
    const bookingsEndpoint = `${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`;

    async function signInFromBook() {
      fireEvent.click(await screen.findByRole("button", { name: "Book" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Sign in to book" }));
      expect(dialog.getByText("Next, you confirm the booking.")).toBeTruthy();
      fireEvent.change(dialog.getByRole("textbox", { name: "Username" }), {
        target: { value: "member" },
      });
      fireEvent.change(dialog.getByLabelText("Password"), { target: { value: "secret" } });
      fireEvent.click(dialog.getByRole("button", { name: "Sign in and continue" }));
    }

    it("offers no booking when sign-in is unavailable", async () => {
      server.use(
        http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Available class")])),
      );
      renderPage([1]);

      await screen.findByText("Available class");
      expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
    });

    it("signs in from Book and continues to that class's confirmation", async () => {
      let postRequests = 0;
      server.use(
        http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Available class")])),
        http.get(bookingsEndpoint, () => HttpResponse.json([])),
        http.post(bookingsEndpoint, () => {
          postRequests += 1;
          return new HttpResponse(null, { status: 201 });
        }),
      );
      renderPage([1], undefined, {}, true);

      await signInFromBook();

      const confirmation = within(await screen.findByRole("dialog", { name: "Confirm booking" }));
      expect(postRequests).toBe(0);
      fireEvent.click(confirmation.getByRole("button", { name: "Confirm booking" }));
      await waitFor(() => expect(postRequests).toBe(1));
    });

    it("shows an existing booking instead of asking to book the class again", async () => {
      server.use(
        http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Available class")])),
        http.get(bookingsEndpoint, () =>
          HttpResponse.json([
            {
              type: "groupActivityBooking",
              groupActivity: { id: 101 },
              groupActivityBooking: { id: 700001 },
            },
          ]),
        ),
      );
      renderPage([1], undefined, {}, true);

      await signInFromBook();

      expect(await screen.findByText("Already booked")).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() =>
        expect(document.activeElement?.getAttribute("data-activity-id")).toBe("101"),
      );
    });
  });

  it("joins a waiting list only after confirmation and reconciles the refetched state", async () => {
    let waitingListJoined = false;
    let postRequests = 0;
    server.use(
      http.get(scheduleEndpoint, () =>
        HttpResponse.json([
          {
            ...activity(102, "Wait-listed class"),
            slots: { leftToBook: 0, hasWaitingList: true },
          },
        ]),
      ),
      http.get(`${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`, () =>
        HttpResponse.json(
          waitingListJoined
            ? [
                {
                  groupActivity: { id: 102 },
                  waitingListBooking: { id: 700002, waitingListPosition: 1 },
                  type: "waitingListBooking",
                },
              ]
            : [],
        ),
      ),
      http.post(
        `${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`,
        async ({ request }) => {
          postRequests += 1;
          expect(await request.json()).toEqual({
            groupActivity: 102,
            allowWaitingList: true,
          });
          waitingListJoined = true;
          return new HttpResponse(null, { status: 201 });
        },
      ),
    );

    renderPage([1], "900001");

    const join = await screen.findByRole("button", { name: "Join waiting list" });
    fireEvent.click(join);
    expect(postRequests).toBe(0);
    expect(screen.getByText(/This does not book a spot/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Join waiting list" }));

    expect(await screen.findByText("Queue position 1")).toBeTruthy();
    expect(postRequests).toBe(1);
    expect(screen.queryByRole("button", { name: "Join waiting list" })).toBeNull();
  });

  it("cancels an ordinary booking only after confirmation and reconciles refetched state", async () => {
    let bookingExists = true;
    let deleteRequests = 0;
    server.use(
      http.get(scheduleEndpoint, () => HttpResponse.json([activity(101, "Booked class")])),
      http.get(`${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities`, () =>
        HttpResponse.json(
          bookingExists
            ? [
                {
                  groupActivity: { id: 101 },
                  groupActivityBooking: { id: 700001 },
                  type: "groupActivityBooking",
                },
              ]
            : [],
        ),
      ),
      http.delete(
        `${REAL_API_BASE_URL}/customers/:customerId/bookings/groupactivities/:bookingId`,
        ({ params, request }) => {
          deleteRequests += 1;
          expect(params.customerId).toBe("900001");
          expect(params.bookingId).toBe("700001");
          expect(new URL(request.url).searchParams.get("bookingType")).toBe("groupActivityBooking");
          bookingExists = false;
          return new HttpResponse(null, { status: 204 });
        },
      ),
    );

    renderPage([1], "900001");

    const cancel = await screen.findByRole("button", { name: "Cancel booking" });
    fireEvent.click(cancel);
    expect(deleteRequests).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    expect(await screen.findByRole("button", { name: "Book" })).toBeTruthy();
    expect(deleteRequests).toBe(1);
    expect(screen.queryByText("Already booked")).toBeNull();
  });

  it("keeps successful locations visible and retries only a failed location", async () => {
    let failedLocationRequests = 0;
    server.use(
      http.get(scheduleEndpoint, ({ params }) => {
        const businessUnit = Number(params.businessUnit);
        if (businessUnit === 4128 && failedLocationRequests++ === 0) {
          return HttpResponse.json({ message: "Unavailable" }, { status: 503 });
        }
        return HttpResponse.json([
          activity(businessUnit, businessUnit === 4128 ? "Recovered class" : "Available class"),
        ]);
      }),
    );

    renderPage([1, 4128]);

    expect(await screen.findByText("Available class")).toBeTruthy();
    expect(await screen.findByText("Classes from one location could not be loaded.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Recovered class")).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText("Classes from one location could not be loaded.")).toBeNull();
    });
    expect(failedLocationRequests).toBe(2);
  });

  it("offers every filter option returned by the bootstrap requests", async () => {
    server.use(
      http.get(scheduleEndpoint, () =>
        HttpResponse.json([
          {
            ...activity(1, "Haga class"),
            instructors: [{ id: 21, name: "Local instructor" }],
            groupActivityProduct: { id: 201, name: "Local class type" },
          },
        ]),
      ),
      http.get(`${REAL_API_BASE_URL}/services/groupactivityinstructors`, () =>
        HttpResponse.json([
          { id: 21, name: "Local instructor" },
          { id: 22, name: "Other instructor" },
        ]),
      ),
      http.get(`${REAL_API_BASE_URL}/products/groupactivities`, () =>
        HttpResponse.json([
          { id: 201, name: "Local class type" },
          { id: 202, name: "Other class type" },
        ]),
      ),
    );

    renderPage([1]);

    expect(await screen.findByText("Haga class")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
    const browseButtons = await screen.findAllByRole("button", { name: "Browse options" });
    browseButtons.forEach((button) => fireEvent.click(button));

    expect(await screen.findByRole("checkbox", { name: "Local instructor" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Other instructor" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Local class type" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Other class type" })).toBeTruthy();
  });

  it("offers recovery when the complete schedule request fails", async () => {
    let requests = 0;
    server.use(
      http.get(scheduleEndpoint, () => {
        requests += 1;
        return requests === 1
          ? HttpResponse.json({ message: "Unavailable" }, { status: 503 })
          : HttpResponse.json([activity(1, "Schedule restored")]);
      }),
    );

    renderPage([1]);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The schedule could not be loaded.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Schedule restored")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
