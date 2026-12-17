/* Art ids: what a name in the art cache (FORMAT.md, "Names") stands for. Each source of card art has
 * its own kind of id, with its own maker below, and ArtCache_IdParse reads any name back:
 *
 *   SCRYFALL  "<uuid>", "<uuid>-back"     a Scryfall card face's art: art_crop/, small/, normal/,
 *                                          large/ and png/ hold Scryfall's images of it, depth/ its map
 *   ARENA     "arena-<art id>"            an Arena card art, whose picture is in the Arena asset cache
 *                                          (art/<6-digit id>_AIF.png): depth/ holds its map
 *   TORIMON   "torimon-<set>-<number>"    a Tori-Mon card's art, whose picture is in the mtg-ai-assets
 *                                          checkout (torimon/<set>/<number>.png): depth/ holds its map
 *
 * A Tori-Mon id is composite: the set's code and the card's number in it. A later format may add
 * fields after the number ("-<field>"); today's parser refuses a name with any.
 *
 * Every name is lowercase ASCII letters, digits, '-' and '_': the same file on Windows, macOS and
 * Linux, on case-insensitive disks and on SMB and NFS shares. Pure string functions: no files, no
 * SQLite, so the torimtg client builds this file too (the cache itself is artcache.h). */
#ifndef ARTCACHE_ARTID_H
#define ARTCACHE_ARTID_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define ARTCACHE_NAME_CAP 48             /* a name and its NUL */
#define ARTCACHE_SCRYFALL_ID_CAP 37      /* 8-4-4-4-12 hex digits and the NUL */
#define ARTCACHE_ARENA_ID_MAX 999999999  /* an Arena art id: 1 to 9 digits */
#define ARTCACHE_TORIMON_SET_CAP 17      /* a Tori-Mon set code (1 to 16 characters) and its NUL */
#define ARTCACHE_TORIMON_NUMBER_MAX 9999 /* a card's number in its set: 1 to 9999 */

enum ArtCacheIdKind
{
    ARTCACHE_ID_NONE = 0, /* not a name */
    ARTCACHE_ID_SCRYFALL,
    ARTCACHE_ID_ARENA,
    ARTCACHE_ID_TORIMON,
};

struct ArtCacheId
{
    enum ArtCacheIdKind kind;
    union
    {
        struct
        {
            char id[ARTCACHE_SCRYFALL_ID_CAP]; /* lowercase */
            bool back;                         /* the back face of a double-faced card */
        } scryfall;
        struct
        {
            int32_t art; /* 1 .. ARTCACHE_ARENA_ID_MAX */
        } arena;
        struct
        {
            char set[ARTCACHE_TORIMON_SET_CAP]; /* lowercase: a letter, then letters, digits, '_' */
            int32_t number;                     /* 1 .. ARTCACHE_TORIMON_NUMBER_MAX */
        } torimon;
    };
};

/* -- making a name, one maker per kind -------------------------------------------------------------- */

/* "<uuid>" or "<uuid>-back" into out (ARTCACHE_NAME_CAP); uppercase hex is taken and lowercased. False
 * (out "") when uuid is not 8-4-4-4-12 hex digits. */
bool
ArtCache_ScryfallName(
    const char* uuid,
    bool back,
    char* out);

/* "arena-<art id>" into out; false (out "") outside 1 .. ARTCACHE_ARENA_ID_MAX. */
bool
ArtCache_ArenaName(
    int64_t art_id,
    char* out);

/* "torimon-<set>-<number>" into out; uppercase letters in set are taken and lowercased. False (out "")
 * when set is not a set code (ArtCache_TorimonSetOk) or number is outside 1 .. ARTCACHE_TORIMON_NUMBER_MAX. */
bool
ArtCache_TorimonName(
    const char* set,
    int32_t number,
    char* out);

/* Whether set is a Tori-Mon set code: 1 to 16 of a-z, 0-9 and '_', starting with a letter (uppercase
 * letters too: the makers lowercase them). */
bool
ArtCache_TorimonSetOk(const char* set);

/* id's name, whatever its kind; false (out "") for ARTCACHE_ID_NONE or fields out of range. */
bool
ArtCache_IdName(
    const struct ArtCacheId* id,
    char* out);

/* -- reading a name ---------------------------------------------------------------------------------- */

/* The kind of id name is, its fields into *out (NULL: only the kind; zeroed for NONE). A Scryfall id
 * may be in uppercase (out has it lowercased); the other kinds are read only in the canonical form
 * the makers write (lowercase, a number without leading zeros). */
enum ArtCacheIdKind
ArtCache_IdParse(
    const char* name,
    struct ArtCacheId* out);

/* -- where a Tori-Mon card's picture is --------------------------------------------------------------- */

/* "<set>/<number>.png" (set lowercased), the picture's path under the checkout's torimon/ folder, into
 * out; false when it does not fit or the id is not valid. */
bool
ArtCache_TorimonFile(
    const char* set,
    int32_t number,
    char* out,
    size_t cap);

#endif
