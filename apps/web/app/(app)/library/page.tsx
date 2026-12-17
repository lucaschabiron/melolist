import { myLibrary } from "../my-library";
import { AlbumListTab } from "../profile/[handle]/profile-tabs";

export default async function LibraryPage() {
    const library = await myLibrary();
    return (
        <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-20">
            <AlbumListTab standalone items={await library.all("library")} />
        </main>
    );
}
