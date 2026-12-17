import { myLibrary } from "../my-library";
import { ReviewsTab } from "../profile/[handle]/profile-tabs";

export default async function ReviewsPage() {
    const library = await myLibrary();
    return (
        <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-20">
            <ReviewsTab
                standalone
                initialItems={await library.all("reviews")}
                canManage
            />
        </main>
    );
}
