package dev.mtgui.gateway;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import dev.mtgui.gateway.ClientSession.GatewayException;
import mage.cards.decks.Deck;
import mage.cards.decks.DeckCardLists;
import mage.cards.decks.DeckValidator;
import mage.cards.decks.DeckValidatorFactory;
import mage.game.GameException;
import mage.players.PlayerType;
import mage.remote.SessionImpl;
import mage.view.SeatView;
import mage.view.TableView;

import java.util.UUID;

/** The two deck proposals belong to this table. Each signature belongs to a specific human seat. */
final class BotPod {
    static final String FORMAT = "Variant Magic - Commander";
    final String hostToken;
    private final String password;
    private final Proposal[] proposals = {new Proposal(), new Proposal()};

    BotPod(String hostToken, String password) {
        this.hostToken = hostToken;
        this.password = password;
    }

    private static final class Proposal {
        int revision;
        String list = "";
        String commanders = "";
        UUID author;
        UUID reviewer;
        DeckCardLists deck;
    }

    private static String playerName(TableView table, UUID id) {
        if (id == null) return null;
        return table.getSeats().stream().filter(s -> id.equals(s.getPlayerId()))
                .map(SeatView::getPlayerName).findFirst().orElse(null);
    }

    synchronized JsonArray view(TableView table) {
        JsonArray decks = new JsonArray();
        for (Proposal p : proposals) {
            JsonObject deck = new JsonObject();
            deck.addProperty("revision", p.revision);
            deck.addProperty("list", p.list);
            deck.addProperty("commanders", p.commanders);
            deck.addProperty("author", playerName(table, p.author));
            deck.addProperty("reviewer", playerName(table, p.reviewer));
            decks.add(deck);
        }
        return decks;
    }

    void update(TableView table, UUID player, int index, int revision, boolean approve, String list) throws GatewayException {
        if (index < 0 || index >= proposals.length) throw new GatewayException("Choose a computer seat.");
        Proposal p = proposals[index];
        if (p.revision != revision) throw new GatewayException("The deck changed. Review the latest list.");
        if (approve) {
            if (player.equals(p.author)) throw new GatewayException("The other player must approve your deck.");
            if (playerName(table, p.author) == null) throw new GatewayException("A seated player must submit this deck first.");
            p.reviewer = player;
            return;
        }
        if (list == null || list.isBlank()) throw new GatewayException("Enter a Commander decklist.");
        DeckText.Result parsed = DeckText.parse(list, null);
        if (!parsed.errors.isEmpty()) throw new GatewayException(String.join("\n", parsed.errors));
        DeckValidator validator = DeckValidatorFactory.instance.createDeckValidator(FORMAT);
        try {
            if (!validator.validate(Deck.load(parsed.deck, false, false))) {
                throw new GatewayException(validator.getErrorsListInfo());
            }
        } catch (GameException e) {
            throw new GatewayException(e.getMessage());
        }
        p.revision++;
        p.list = list;
        p.commanders = String.join(" & ", parsed.commanders);
        p.deck = parsed.deck;
        p.author = player;
        p.reviewer = null;
    }

    void requireApprovals(TableView table) throws GatewayException {
        for (Proposal p : proposals) {
            if (playerName(table, p.author) == null || playerName(table, p.reviewer) == null) {
                throw new GatewayException("Both computer decks need approval from the other seated player.");
            }
        }
    }

    void seatBots(SessionImpl session, TableView table) throws GatewayException {
        for (int i = 0; i < proposals.length; i++) {
            String name = "Computer " + (i + 1);
            if (!session.joinTable(session.getMainRoomId(), table.getTableId(), name, PlayerType.COMPUTER_MAD,
                    1, proposals[i].deck, password)) {
                throw new GatewayException("Could not seat " + name + ". " + session.getLastError());
            }
        }
    }

    void departed(UUID player) {
        for (Proposal p : proposals) {
            if (player.equals(p.author) || player.equals(p.reviewer)) {
                if (player.equals(p.author)) p.author = null;
                p.reviewer = null;
                p.revision++;
            }
        }
    }
}
