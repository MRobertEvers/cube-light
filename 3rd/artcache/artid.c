/* Art ids: artid.h. */
#include "artid.h"

#include <stdio.h>
#include <string.h>

#define ARENA_PREFIX "arena-"
#define TORIMON_PREFIX "torimon-"

static bool
is_hex(char c)
{
    return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
}

static char
lower(char c)
{
    return c >= 'A' && c <= 'Z' ? (char)(c - 'A' + 'a') : c;
}

/* Whether s starts with 8-4-4-4-12 hex digits. */
static bool
uuid_at(const char* s)
{
    for( int i = 0; i < 36; i++ )
    {
        bool dash = i == 8 || i == 13 || i == 18 || i == 23;
        if( dash ? s[i] != '-' : !is_hex(s[i]) )
            return false;
    }
    return true;
}

/* The decimal number in [s, e): no sign, no leading zero, at most `max`. -1 when it is not one. */
static int64_t
number_in(
    const char* s,
    const char* e,
    int64_t max)
{
    if( s >= e || e - s > 10 || *s == '0' )
        return -1;
    int64_t v = 0;
    for( const char* p = s; p < e; p++ )
    {
        if( *p < '0' || *p > '9' )
            return -1;
        v = v * 10 + (*p - '0');
    }
    return v <= max ? v : -1;
}

/* Whether [s, e) is a set code, lowercase only when `canonical`. */
static bool
set_in(
    const char* s,
    const char* e,
    bool canonical)
{
    if( s >= e || e - s >= ARTCACHE_TORIMON_SET_CAP )
        return false;
    for( const char* p = s; p < e; p++ )
    {
        char c = canonical ? *p : lower(*p);
        bool letter = c >= 'a' && c <= 'z';
        if( p == s ? !letter : !(letter || (c >= '0' && c <= '9') || c == '_') )
            return false;
    }
    return true;
}

/* -- making ------------------------------------------------------------------------------------------ */

bool
ArtCache_ScryfallName(
    const char* uuid,
    bool back,
    char* out)
{
    out[0] = 0;
    if( !uuid || !uuid_at(uuid) || uuid[36] != 0 )
        return false;
    for( int i = 0; i < 36; i++ )
        out[i] = lower(uuid[i]);
    snprintf(out + 36, ARTCACHE_NAME_CAP - 36, "%s", back ? "-back" : "");
    return true;
}

bool
ArtCache_ArenaName(
    int64_t art_id,
    char* out)
{
    out[0] = 0;
    if( art_id < 1 || art_id > ARTCACHE_ARENA_ID_MAX )
        return false;
    snprintf(out, ARTCACHE_NAME_CAP, ARENA_PREFIX "%d", (int)art_id);
    return true;
}

bool
ArtCache_TorimonSetOk(const char* set)
{
    return set && set_in(set, set + strlen(set), false);
}

bool
ArtCache_TorimonName(
    const char* set,
    int32_t number,
    char* out)
{
    out[0] = 0;
    if( !ArtCache_TorimonSetOk(set) || number < 1 || number > ARTCACHE_TORIMON_NUMBER_MAX )
        return false;
    char code[ARTCACHE_TORIMON_SET_CAP];
    size_t n = strlen(set);
    for( size_t i = 0; i <= n; i++ )
        code[i] = lower(set[i]);
    snprintf(out, ARTCACHE_NAME_CAP, TORIMON_PREFIX "%s-%d", code, (int)number);
    return true;
}

bool
ArtCache_IdName(
    const struct ArtCacheId* id,
    char* out)
{
    out[0] = 0;
    if( !id )
        return false;
    switch( id->kind )
    {
    case ARTCACHE_ID_SCRYFALL:
        return ArtCache_ScryfallName(id->scryfall.id, id->scryfall.back, out);
    case ARTCACHE_ID_ARENA:
        return ArtCache_ArenaName(id->arena.art, out);
    case ARTCACHE_ID_TORIMON:
        return ArtCache_TorimonName(id->torimon.set, id->torimon.number, out);
    case ARTCACHE_ID_NONE:
        break;
    }
    return false;
}

/* -- reading ----------------------------------------------------------------------------------------- */

enum ArtCacheIdKind
ArtCache_IdParse(
    const char* name,
    struct ArtCacheId* out)
{
    struct ArtCacheId id;
    memset(&id, 0, sizeof id);
    if( out )
        memset(out, 0, sizeof *out);
    if( !name )
        return ARTCACHE_ID_NONE;
    size_t n = strlen(name);
    if( n >= ARTCACHE_NAME_CAP )
        return ARTCACHE_ID_NONE;
    if( n >= 36 && uuid_at(name) && (name[36] == 0 || strcmp(name + 36, "-back") == 0) )
    {
        id.kind = ARTCACHE_ID_SCRYFALL;
        for( int i = 0; i < 36; i++ )
            id.scryfall.id[i] = lower(name[i]);
        id.scryfall.back = name[36] != 0;
    }
    else if( strncmp(name, ARENA_PREFIX, sizeof ARENA_PREFIX - 1) == 0 )
    {
        int64_t v = number_in(name + sizeof ARENA_PREFIX - 1, name + n, ARTCACHE_ARENA_ID_MAX);
        if( v < 0 )
            return ARTCACHE_ID_NONE;
        id.kind = ARTCACHE_ID_ARENA;
        id.arena.art = (int32_t)v;
    }
    else if( strncmp(name, TORIMON_PREFIX, sizeof TORIMON_PREFIX - 1) == 0 )
    {
        const char* set = name + sizeof TORIMON_PREFIX - 1;
        const char* dash = strchr(set, '-');
        if( !dash || !set_in(set, dash, true) )
            return ARTCACHE_ID_NONE;
        int64_t v = number_in(dash + 1, name + n, ARTCACHE_TORIMON_NUMBER_MAX);
        if( v < 0 )
            return ARTCACHE_ID_NONE;
        id.kind = ARTCACHE_ID_TORIMON;
        memcpy(id.torimon.set, set, (size_t)(dash - set));
        id.torimon.number = (int32_t)v;
    }
    else
        return ARTCACHE_ID_NONE;
    if( out )
        *out = id;
    return id.kind;
}

bool
ArtCache_TorimonFile(
    const char* set,
    int32_t number,
    char* out,
    size_t cap)
{
    char name[ARTCACHE_NAME_CAP];
    if( cap )
        out[0] = 0;
    if( !ArtCache_TorimonName(set, number, name) )
        return false;
    /* the name is torimon-<set>-<number>: its set is lowercased already */
    const char* code = name + sizeof TORIMON_PREFIX - 1;
    const char* dash = strchr(code, '-');
    int k = snprintf(out, cap, "%.*s/%d.png", (int)(dash - code), code, (int)number);
    if( k < 0 || (size_t)k >= cap )
    {
        if( cap )
            out[0] = 0;
        return false;
    }
    return true;
}
