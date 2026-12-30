import type { Meta, StoryObj } from "@storybook/tanstack-react";
import { delay, http, HttpResponse, type RequestHandler } from "msw";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { API_BASE_URL } from "../../../api/client";
import { mockCustomerBookings } from "../../../mocks/fixtures/bookings";
import { handlers } from "../../../mocks/handlers";
import { MOCK_CUSTOMER_ID } from "../../../mocks/mockSession";
import { scheduleFixtures } from "../../../mocks/fixtures/schedule";
import type { GroupActivityBooking } from "../model/bookings";
import { BookingsPage } from "./BookingsPage";

const endpoint = `${API_BASE_URL}/customers/:customerId/bookings/groupactivities`;
const queuedActivity = {
  ...scheduleFixtures.waitingList,
  duration: { start: "2099-07-28T17:00:00.000Z", end: "2099-07-28T18:15:00.000Z" },
};
const cancellationEndpoint = `${endpoint}/:bookingId`;

function withDefaultHandlers(...storyHandlers: RequestHandler[]) {
  return { handlers: [...storyHandlers, ...handlers] };
}

function cancellationHandlers(fails = false) {
  let bookings = [...mockCustomerBookings];

  return [
    http.get(endpoint, () => HttpResponse.json(bookings)),
    http.delete(cancellationEndpoint, ({ params }) => {
      if (fails) return HttpResponse.json({ message: "Unavailable" }, { status: 503 });
      bookings = bookings.filter(
        ({ groupActivityBooking }) => groupActivityBooking?.id !== Number(params.bookingId),
      );
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

const meta = {
  title: "Application/Pages/My bookings/States",
  component: BookingsPage,
  args: {
    customerId: MOCK_CUSTOMER_ID,
    canSignIn: true,
  },
  parameters: {
    layout: "fullscreen",
    msw: withDefaultHandlers(http.get(endpoint, () => HttpResponse.json(mockCustomerBookings))),
  },
} satisfies Meta<typeof BookingsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Queued: Story = {
  parameters: {
    msw: withDefaultHandlers(
      http.get(endpoint, () =>
        HttpResponse.json([
          {
            businessUnit: queuedActivity.businessUnit,
            duration: queuedActivity.duration,
            groupActivity: { id: queuedActivity.id, name: queuedActivity.name },
            waitingListBooking: { id: 700003, waitingListPosition: 2 },
            type: "waitingListBooking",
          } satisfies GroupActivityBooking,
        ]),
      ),
      http.get(`${API_BASE_URL}/businessunits/:businessUnit/groupactivities/:activityId`, () =>
        HttpResponse.json(queuedActivity),
      ),
    ),
  },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText("Köplats 2 av 3")).toBeVisible();
  },
};

export const CancellationConfirmation: Story = {
  parameters: { msw: withDefaultHandlers(...cancellationHandlers()) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click((await canvas.findAllByRole("button", { name: "Avboka" }))[0]!);
    await expect(page.getByRole("dialog")).toBeVisible();
  },
};

export const CancellationError: Story = {
  parameters: { msw: withDefaultHandlers(...cancellationHandlers(true)) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click((await canvas.findAllByRole("button", { name: "Avboka" }))[0]!);
    await userEvent.click(within(page.getByRole("dialog")).getByRole("button", { name: "Avboka" }));
    await expect(await page.findByRole("alert")).toBeVisible();
  },
};

export const CancellationCompleted: Story = {
  parameters: { msw: withDefaultHandlers(...cancellationHandlers()) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const initialCount = (await canvas.findAllByRole("listitem")).length;
    await userEvent.click(canvas.getAllByRole("button", { name: "Avboka" })[0]!);
    await userEvent.click(within(page.getByRole("dialog")).getByRole("button", { name: "Avboka" }));
    await waitFor(() => expect(canvas.getAllByRole("listitem")).toHaveLength(initialCount - 1));
  },
};

export const Mobile: Story = {
  globals: { viewport: { value: "mobile", isRotated: false } },
};

export const SignedOut: Story = {
  args: { customerId: undefined, onSignIn: async () => undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("button", { name: "Logga in" })).toBeVisible();
  },
};

export const SignInUnavailable: Story = {
  args: { customerId: undefined, canSignIn: false },
};

export const Empty: Story = {
  parameters: { msw: withDefaultHandlers(http.get(endpoint, () => HttpResponse.json([]))) },
};

export const Loading: Story = {
  parameters: {
    msw: withDefaultHandlers(
      http.get(endpoint, async () => {
        await delay("infinite");
        return HttpResponse.json([]);
      }),
    ),
  },
};

export const Error: Story = {
  parameters: {
    msw: withDefaultHandlers(
      http.get(endpoint, () => HttpResponse.json({ message: "Unavailable" }, { status: 503 })),
    ),
  },
};
